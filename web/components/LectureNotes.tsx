'use client'

// A lecture's notes: shown when they exist, offered when they could, and
// nothing at all when the lecture has no transcript to make them from.
// How they are made and limited: lib/makeNotes.ts. What is shown: only points
// the transcript supports, plus the lecturer's own words on deadlines and
// exams (lib/lectureNotes.ts).

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { PaywallModal } from '@/components/PaywallModal'
import { ReadAloudButton } from '@/components/ReadAloudButton'
import { groundedNotes, notesAsText, parseNotes, reminders, NOTES_MIN_CHARS } from '@/lib/lectureNotes'
import { freeNotesLeft, makeNotes, notesEngine, notesState, subscribeNotes, type NotesFailure } from '@/lib/makeNotes'
import { LIMITS } from '@/lib/entitlements'
import { useFeature } from '@/lib/useFeature'
import { AddToGroup } from '@/components/AddToGroup'

const FAILED: Record<Exclude<NotesFailure, 'free_limit'>, string> = {
  too_short: 'This lecture is too short to make notes from.',
  update_app: 'Update Demist from the Microsoft Store to make notes on this computer.',
  busy: 'Too many notes at once. Try again in a few minutes.',
  failed: 'The notes could not be made. Try again.',
}

export function LectureNotes({ sessionId, title, transcript }: { sessionId: string; title: string; transcript: string | null }) {
  const [saved, setSaved] = useState<string | null | undefined>(undefined)   // undefined: not read yet
  const [left, setLeft] = useState<number | null | undefined>(undefined)     // null: unlimited
  const [paywall, setPaywall] = useState(false)
  const [copied, setCopied] = useState(false)
  // Sharing with classmates (app/api/notes/share): undefined while unknown.
  const [shareId, setShareId] = useState<string | null | undefined>(undefined)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareMsg, setShareMsg] = useState('')
  const groupsOn = useFeature('groups')
  const [adding, setAdding] = useState(false)
  const state = useSyncExternalStore(subscribeNotes, () => notesState(sessionId), () => notesState(sessionId))

  useEffect(() => {
    let cancelled = false
    createClient().from('sessions').select('summary').eq('id', sessionId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setSaved((data?.summary as string | null) ?? null) })
    return () => { cancelled = true }
  }, [sessionId])
  useEffect(() => {
    let cancelled = false
    createClient().from('shared_notes').select('id').eq('session_id', sessionId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setShareId((data?.id as string | undefined) ?? null) })
    return () => { cancelled = true }
  }, [sessionId])
  useEffect(() => {
    let cancelled = false
    freeNotesLeft().then(n => { if (!cancelled) setLeft(n) })
    return () => { cancelled = true }
  }, [sessionId, state.status])

  const raw = state.status === 'done' ? state.raw : saved ?? null
  const notes = useMemo(() => parseNotes(raw), [raw])
  const sections = useMemo(() => (notes ? groundedNotes(notes, transcript) : []), [notes, transcript])
  const previewRaw = state.status === 'preview' ? state.raw : null
  const previewSections = useMemo(() => { const n = parseNotes(previewRaw); return n ? groundedNotes(n, transcript) : [] }, [previewRaw, transcript])
  // Computed from the transcript, not written by a model, so free even when
  // the notes themselves are not.
  const remind = useMemo(() => reminders(transcript), [transcript])

  if (saved === undefined) return null
  const usable = (transcript ?? '').trim().length >= NOTES_MIN_CHARS
  if (!notes && !usable) return null

  const label = 'text-[11px] font-bold tracking-[0.15em] uppercase text-gray-600'
  const box = 'mt-4 rounded-xl border dark:border-white/[0.08] border-black/[0.08] dark:bg-white/[0.03] bg-[#F8F6FB] px-4 py-3.5'

  // Out of free notes on the desktop app: the opening of the notes, and the
  // rest locked behind Pro (lib/makeNotes.ts, PREVIEW_PIECES).
  if (!notes && state.status === 'preview' && previewSections.length > 0) {
    return (
      <div className={box}>
        <p className={label + ' mb-2'}>Notes</p>
        <div className="space-y-4">
          {previewSections.map((s, i) => (
            <div key={i}>
              {s.heading && <p className="text-[calc(0.9375rem*var(--df-scale))] font-semibold dark:text-white/90 text-gray-900 mb-1">{s.heading}</p>}
              <ul className="space-y-1.5 list-disc pl-5 marker:text-brand-500/60">
                {s.points.map((p, j) => <li key={j} className="text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/75 text-gray-800">{p}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className="relative mt-4" aria-hidden>
          <div className="space-y-2 blur-[3px] select-none opacity-60">
            {[92, 78, 85, 64].map((w, i) => <div key={i} className="h-3 rounded dark:bg-white/20 bg-gray-300" style={{ width: `${w}%` }} />)}
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl px-3.5 py-3 dark:bg-brand-500/10 bg-brand-50 border dark:border-brand-500/25 border-brand-200">
          <p className="text-[13px] dark:text-brand-200 text-brand-900 leading-relaxed">You have used this month&rsquo;s {LIMITS.free.notesPerMonth} free notes. Pro writes the rest of this lecture&rsquo;s notes, and every lecture after it.</p>
          <button onClick={() => { capture('lecture_notes_preview_unlock_clicked', {}); setPaywall(true) }} className="shrink-0 px-3.5 py-2 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[13px] font-semibold">Unlock</button>
        </div>
        {paywall && <PaywallModal source="lecture_notes_preview" onClose={() => setPaywall(false)} />}
      </div>
    )
  }

  if (notes && (sections.length > 0 || remind.length > 0)) {
    const text = notesAsText(title, sections, remind)
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
        capture('lecture_notes_copied', {})
      } catch { /* clipboard blocked: the notes are still on screen */ }
    }
    const flash = (m: string) => { setShareMsg(m); setTimeout(() => setShareMsg(''), 3000) }
    // Makes (or refreshes) the link, then hands it to the phone's share sheet,
    // or copies it where there is none (desktop browsers, the Windows app).
    const share = async () => {
      if (shareBusy) return
      setShareBusy(true)
      try {
        const res = await fetch('/api/notes/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) })
        const body = await res.json().catch(() => ({}))
        if (!res.ok || !body.url) { flash('Could not share these notes. Try again.'); return }
        setShareId(body.id)
        const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> }
        if (nav.share && window.matchMedia('(pointer: coarse)').matches) {
          try { await nav.share({ title: `${title}: lecture notes`, text: `My notes from ${title}, made with Demist`, url: body.url }); capture('notes_share_sheet_used', {}) } catch { /* closed the sheet */ }
        } else {
          try { await navigator.clipboard.writeText(body.url); flash('Link copied. Paste it in your course chat.') } catch { flash(body.url) }
        }
      } finally { setShareBusy(false) }
    }
    const stopSharing = async () => {
      const res = await fetch('/api/notes/share', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) })
      if (res.ok) { setShareId(null); flash('Stopped sharing. The link no longer works.') } else flash('Could not stop sharing. Try again.')
    }
    return (
      <div className={box}>
        <div className="flex items-center justify-between gap-3 mb-2">
          <p className={label}>Notes</p>
          <div className="flex items-center gap-2">
            <ReadAloudButton text={text} label="Read these notes aloud" />
            <button onClick={copy} className="text-[12px] font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity px-1 py-1">{copied ? 'Copied' : 'Copy'}</button>
            <button onClick={share} disabled={shareBusy || shareId === undefined} className="text-[12px] font-semibold text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity px-1 py-1 disabled:opacity-50">{shareBusy ? 'Sharing…' : <><span className="sm:hidden">Share</span><span className="hidden sm:inline">Share with classmates</span></>}</button>
            {groupsOn && sections.length > 0 && <button onClick={() => setAdding(true)} className="text-[12px] font-semibold text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity px-1 py-1">Add to a group</button>}
          </div>
        </div>
        <div className="space-y-4">
          {sections.map((s, i) => (
            <div key={i}>
              {s.heading && <p className="text-[calc(0.9375rem*var(--df-scale))] font-semibold dark:text-white/90 text-gray-900 mb-1">{s.heading}</p>}
              <ul className="space-y-1.5 list-disc pl-5 marker:text-brand-500/60">
                {s.points.map((p, j) => (
                  <li key={j} className="text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/75 text-gray-800">{p}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {remind.length > 0 && (
          <div className="mt-4 rounded-lg border dark:border-brand-500/20 border-brand-200 dark:bg-brand-500/[0.05] bg-brand-50/60 px-3.5 py-2.5">
            <p className="text-[12px] font-semibold dark:text-brand-300 text-brand-700 mb-1">Dates and reminders, in the lecturer&rsquo;s words</p>
            <ul className="space-y-1 list-disc pl-4">
              {remind.map((r, i) => <li key={i} className="text-[13px] leading-relaxed dark:text-white/75 text-gray-800">{r}</li>)}
            </ul>
          </div>
        )}
        <p className="text-[11px] text-gray-500 mt-3">
          Made automatically from the transcript{notes.by === 'device' ? ', on this computer' : ''}. Check anything important against your lecture.
        </p>
        {(shareId || shareMsg) && (
          <p className="text-[12px] mt-2 dark:text-white/60 text-gray-600" aria-live="polite">
            {shareMsg || <>Shared: anyone with the link can read these notes, not your transcript.{' '}
              <button onClick={stopSharing} className="font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 underline underline-offset-2">Stop sharing</button></>}
          </p>
        )}
        {adding && <AddToGroup sessionId={sessionId} onClose={() => setAdding(false)} />}
      </div>
    )
  }

  const limit = LIMITS.free.notesPerMonth
  const outOfFree = left === 0 || (state.status === 'failed' && state.reason === 'free_limit')
  const working = state.status === 'working'
  const start = () => {
    // On the desktop app an out-of-free lecture gets its locked preview first.
    if (outOfFree && notesEngine() !== 'device') { capture('lecture_notes_locked_clicked', {}); setPaywall(true); return }
    void makeNotes({ sessionId, transcript: transcript ?? '' })
  }
  const note =
    working ? (state.total ? `Reading part ${state.done + 1} of ${state.total}. You can carry on using Demist.` : 'Reading your lecture. This takes a few seconds.')
      : state.status === 'paused' ? 'Paused while you record. Press to carry on after your lecture.'
        : state.status === 'failed' && state.reason !== 'free_limit' ? FAILED[state.reason]
          : outOfFree ? `You have used your ${limit} free notes this month. Pro makes them for every lecture.`
            : notesEngine() === 'device' ? 'Written on this computer from your transcript. Nothing is sent anywhere.'
              : notesEngine() === null ? FAILED.update_app
                : 'Your transcript is sent to our server to write them.'

  return (
    <div className={box}>
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[13px] font-medium dark:text-white/85 text-gray-800">
          Full lecture notes{typeof left === 'number' && left > 0 ? <span className="text-gray-500 font-normal"> · {left} of {limit} free left this month</span> : null}
        </p>
        <p className="text-[12px] text-gray-500 mt-0.5 leading-relaxed" aria-live="polite">{note}</p>
      </div>
      {notesEngine() !== null && (
        <button
          onClick={start}
          disabled={working || left === undefined}
          className="shrink-0 px-3.5 py-2 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[13px] font-semibold disabled:opacity-50 transition-[filter]"
        >
          {working ? 'Making…' : outOfFree ? (notesEngine() === 'device' ? 'Preview notes' : 'See Pro') : state.status === 'paused' ? 'Carry on' : 'Make notes'}
        </button>
      )}
      {paywall && <PaywallModal source="lecture_notes" onClose={() => setPaywall(false)} />}
    </div>
    {remind.length > 0 && (
      <div className="mt-3 pt-3 border-t dark:border-white/[0.06] border-black/[0.06]">
        <p className="text-[12px] font-semibold dark:text-brand-300 text-brand-700 mb-1">Dates and reminders, in the lecturer&rsquo;s words</p>
        <ul className="space-y-1 list-disc pl-4">
          {remind.map((r, i) => <li key={i} className="text-[13px] leading-relaxed dark:text-white/75 text-gray-800">{r}</li>)}
        </ul>
      </div>
    )}
    </div>
  )
}
