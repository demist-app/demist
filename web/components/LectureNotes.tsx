'use client'

// A lecture's notes: shown when they exist, offered when they could, and
// nothing at all when the lecture has no transcript to make them from.
// How they are made and limited: lib/makeNotes.ts. What is shown: only points
// the transcript supports, plus the lecturer's own words on deadlines and
// exams (lib/lectureNotes.ts).

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { PaywallModal } from '@/components/PaywallModal'
import { ReadAloudButton } from '@/components/ReadAloudButton'
import { groundedNotes, notesAsText, parseNotes, reminders, NOTES_MIN_CHARS } from '@/lib/lectureNotes'
import { freeNotesLeft, makeNotes, notesEngine, notesState, subscribeNotes, type NotesFailure } from '@/lib/makeNotes'
import { LIMITS } from '@/lib/entitlements'
import { useFeature } from '@/lib/useFeature'
import { useStudyTool } from '@/lib/useStudyTool'
import { useNoteEdits } from '@/lib/useNoteEdits'
import { tidy } from '@/lib/noteEdits'
import { makeSourceFinder, type NoteSource } from '@/lib/noteSource'
import { printNotes, saveAsWord, withDateAndWords } from '@/lib/saveNotes'
import { groupError } from '@/lib/groups'
import { AddToGroup } from '@/components/AddToGroup'
import { AskAge } from '@/components/AskAge'
import { primary, quiet, Sheet } from '@/components/GroupUi'
import { NoteExtras } from '@/components/lecture/NoteExtras'
import { NotePoint } from '@/components/lecture/NotePoint'
import { NotesEditor } from '@/components/lecture/NotesEditor'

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
  const [askAge, setAskAge] = useState(false)
  const [takenDown, setTakenDown] = useState(false)
  const editOn = useFeature('edit_notes'), saveOn = useFeature('save_notes')
  const sourceOn = useFeature('note_source'), simplerOn = useStudyTool('simpler')
  const { state: edits, store } = useNoteEdits(sessionId, editOn)
  const [editing, setEditing] = useState(false)
  const [other, setOther] = useState(false)            // a shorter or translated version is showing
  const [closing, setClosing] = useState(false)
  const [menu, setMenu] = useState(false)
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState(false)          // "Go back to the original?"
  const [revertError, setRevertError] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const editorTop = useRef<HTMLParagraphElement>(null)
  const state = useSyncExternalStore(subscribeNotes, () => notesState(sessionId), () => notesState(sessionId))

  useEffect(() => {
    let cancelled = false
    createClient().from('sessions').select('summary').eq('id', sessionId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setSaved((data?.summary as string | null) ?? null) })
    return () => { cancelled = true }
  }, [sessionId])
  useEffect(() => {
    let cancelled = false
    createClient().from('shared_notes').select('id, hidden_at').eq('session_id', sessionId).maybeSingle()
      .then(({ data }) => { if (cancelled) return; setTakenDown(!!data?.hidden_at); setShareId(data && !data.hidden_at ? data.id as string : null) })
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
  // The student's own version, when there is one, is what they see and share.
  // It is never put through groundedNotes (lib/noteEdits.ts).
  const edited = edits.sections !== null
  const shown = useMemo(() => (edits.sections ? tidy(edits.sections) : sections), [edits.sections, sections])
  // Points still in the notes' own words. The student's lines were not said by
  // the lecturer, so they are never sent looking for where they were.
  const madePoints = useMemo(() => new Set(sections.flatMap(s => s.points)), [sections])
  const finder = useRef<{ for: string; find: (p: string) => NoteSource | null } | null>(null)
  const findSource = (point: string) => {
    if (!transcript) return null
    if (finder.current?.for !== transcript) finder.current = { for: transcript, find: makeSourceFinder(transcript) }
    return finder.current.find(point)
  }
  const previewRaw = state.status === 'preview' ? state.raw : null
  const previewSections = useMemo(() => { const n = parseNotes(previewRaw); return n ? groundedNotes(n, transcript) : [] }, [previewRaw, transcript])
  // Computed from the transcript, not written by a model, so free even when
  // the notes themselves are not.
  const remind = useMemo(() => reminders(transcript), [transcript])

  if (saved === undefined) return null
  const usable = (transcript ?? '').trim().length >= NOTES_MIN_CHARS
  // Said, not left blank: a first test lecture is nearly always this short.
  if (!notes && !usable) return transcript?.trim()
    ? <p className="mt-4 text-[14px] leading-relaxed dark:text-white/60 text-gray-600">This lecture is too short for notes. They need about two minutes of talking.</p>
    : null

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

  if (notes && (sections.length > 0 || remind.length > 0 || edited)) {
    const text = notesAsText(title, shown, remind, edited)
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
        capture('lecture_notes_copied', {})
      } catch { /* clipboard blocked: the notes are still on screen */ }
    }
    const flash = (m: string) => { setShareMsg(m); setTimeout(() => setShareMsg(''), 3000) }
    // The server copies what is saved, so unsaved changes have to land first or
    // classmates would get something other than what is on the screen.
    const allSaved = async () => {
      if (!store || await store.flush()) return true
      flash('Your changes are not saved yet, so these notes were not shared. Try again.')
      return false
    }
    // Makes (or refreshes) the link, then hands it to the phone's share sheet,
    // or copies it where there is none (desktop browsers, the Windows app).
    const share = async () => {
      if (shareBusy) return
      setShareBusy(true)
      try {
        if (!await allSaved()) return
        const res = await fetch('/api/notes/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) })
        const body = await res.json().catch(() => ({}))
        if (body.error === 'age_unknown') { setAskAge(true); return }
        if (['removed', 'blocked', 'too_young'].includes(body.error)) { flash(groupError(body.error)); return }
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
    const addToGroup = async () => { if (await allSaved()) setAdding(true) }
    const save = async (kind: 'word' | 'pdf') => {
      if (saving) return
      setSaving(true)
      try {
        const file = await withDateAndWords(sessionId, { title, sections: shown, reminders: remind, edited })
        if (kind === 'word') await saveAsWord(file); else printNotes(file)
        capture('lecture_notes_saved', { kind, edited, words: file.words.length })
      } catch { flash('These notes could not be saved. Check your connection and try again.') } finally { setSaving(false) }
    }
    const startEditing = () => {
      capture('lecture_notes_edit_opened', { again: edited })
      setMenu(false); setEditing(true)
      // Not into a box: on a phone that would throw the keyboard up at once.
      setTimeout(() => editorTop.current?.focus(), 0)
    }
    const doneEditing = async () => {
      setClosing(true)
      const ok = store ? await store.flush() : true
      setClosing(false)
      // With no connection the typing is safe on this device and keeps being
      // retried, so the student is not held here. Anything else needs them.
      const now = store?.state()
      if (!ok && !(now?.status === 'failed' && now.kept)) return
      capture('lecture_notes_edited', { points: shown.reduce((n, s) => n + s.points.length, 0), own: shown.flatMap(s => s.points).filter(p => !madePoints.has(p)).length })
      setEditing(false)
      setTimeout(() => editButton.current?.focus(), 0)
    }
    const goBack = async () => {
      setRevertError(false)
      const ok = store ? await store.revert() : false
      if (!ok && store?.state().status !== 'conflict') { setRevertError(true); return }
      if (ok) capture('lecture_notes_reverted', {})
      setAsking(false); setEditing(false)
    }

    const head = 'min-h-10 px-1.5 text-[13px] font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity disabled:opacity-50'
    const option = 'min-h-10 px-3 rounded-xl border dark:border-white/[0.1] border-black/[0.14] text-[13px] font-medium dark:text-gray-200 text-gray-800 dark:hover:bg-white/[0.05] hover:bg-black/[0.03] transition-colors disabled:opacity-50'
    const roomier = editOn || saveOn
    const ready = edits.phase === 'ready'
    const conflict = edits.status === 'conflict'
    const trouble = conflict || edits.status === 'failed' || edits.status === 'too_long'
    const canShare = shown.some(s => s.points.length > 0)
    const done = <button onClick={doneEditing} disabled={closing} className="min-h-10 px-4 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[13px] font-semibold disabled:opacity-50 transition-[filter]">{closing ? 'Saving…' : 'Done'}</button>

    return (
      <div className={box}>
        {editing ? (
          <div className="flex items-center justify-between gap-3 mb-3">
            <p ref={editorTop} tabIndex={-1} className="text-[14px] font-semibold dark:text-white/90 text-gray-900 focus:outline-none">Editing your notes</p>
            <div className="flex items-center gap-3">
              {/* Not announced: it would speak after every pause in typing. */}
              <span className="text-[12px] text-gray-500">{edits.status === 'saved' ? 'Saved' : edits.status === 'unsaved' || edits.status === 'saving' ? 'Saving…' : trouble ? 'Not saved' : ''}</span>
              {done}
            </div>
          </div>
        ) : roomier ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 mb-2">
            <p className={label}>Notes</p>
            <div className="flex flex-wrap items-center justify-end gap-x-1.5">
              <ReadAloudButton text={text} label="Read these notes aloud" className="min-h-10 px-1.5" />
              <button onClick={copy} className={head}>{copied ? 'Copied' : 'Copy'}</button>
              {editOn && <button ref={editButton} onClick={startEditing} disabled={!ready} className={head}>Edit</button>}
              <button
                ref={menuButton} onClick={() => setMenu(!menu)} aria-expanded={menu} aria-controls={`save-share-${sessionId}`}
                className={head}
              >{saveOn ? 'Save or share' : 'Share'}</button>
            </div>
          </div>
        ) : (
        <div className="flex items-center justify-between gap-3 mb-2">
          <p className={label}>Notes</p>
          <div className="flex items-center gap-2">
            <ReadAloudButton text={text} label="Read these notes aloud" />
            <button onClick={copy} className="text-[12px] font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity px-1 py-1">{copied ? 'Copied' : 'Copy'}</button>
            <button onClick={share} disabled={shareBusy || shareId === undefined} className="text-[12px] font-semibold text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity px-1 py-1 disabled:opacity-50">{shareBusy ? 'Sharing…' : <><span className="sm:hidden">Share</span><span className="hidden sm:inline">Share with classmates</span></>}</button>
            {groupsOn && sections.length > 0 && <button onClick={() => setAdding(true)} className="text-[12px] font-semibold text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity px-1 py-1">Add to a group</button>}
          </div>
        </div>
        )}
        {/* In the page rather than floating over it, so the History card cannot cut it off. */}
        {roomier && !editing && (
          <div id={`save-share-${sessionId}`} hidden={!menu} className="mb-4" onKeyDown={e => { if (e.key === 'Escape') { setMenu(false); menuButton.current?.focus() } }}>
            <div className="flex flex-wrap gap-2">
              {saveOn && <button onClick={() => save('word')} disabled={saving} className={option}>Save as Word</button>}
              {saveOn && <button onClick={() => save('pdf')} disabled={saving} className={option}>Print or save as PDF</button>}
              {canShare && <button onClick={share} disabled={shareBusy || shareId === undefined} className={option}>{shareBusy ? 'Sharing…' : 'Share with classmates'}</button>}
              {groupsOn && canShare && <button onClick={addToGroup} className={option}>Add to a group</button>}
            </div>
            {saveOn && <p className="text-[12px] text-gray-500 mt-2">For a PDF, choose &ldquo;Save as PDF&rdquo; as the printer in the window that opens.</p>}
          </div>
        )}
        {edits.phase === 'failed' && (
          <p role="alert" className="mb-3 text-[13px] dark:text-white/80 text-gray-800">We could not check whether you have changed these notes, so this is the original.{' '}
            <button onClick={() => void store?.load()} className="min-h-10 font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">Try again</button></p>
        )}
        {editOn && <div role="status">
          {trouble && (
            <div className="mb-4 rounded-xl border dark:border-brand-500/25 border-brand-200 dark:bg-brand-500/[0.07] bg-brand-50 px-3.5 py-3 text-[13px] leading-relaxed dark:text-white/85 text-gray-800">
              {conflict ? (
                <>
                  <p>These notes were also changed somewhere else, such as another tab or device. Which would you like to keep?</p>
                  <details className="mt-1.5">
                    <summary className="cursor-pointer min-h-10 flex items-center font-medium text-brand-700 dark:text-brand-300">See the other version</summary>
                    <div className="max-h-60 overflow-y-auto whitespace-pre-wrap" tabIndex={0} aria-label="The other version">
                      {(edits.theirs ?? sections).map(s => [s.heading, ...s.points.map(p => `• ${p}`)].filter(Boolean).join('\n')).join('\n\n') || 'It is empty.'}
                    </div>
                  </details>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button onClick={() => void store?.settle('mine')} className={option}>Keep what is on this screen</button>
                    <button onClick={() => void store?.settle('theirs')} className={option}>Use the other version</button>
                  </div>
                </>
              ) : edits.status === 'too_long' ? <p>These notes are too long to save. Delete something, and they will save again.</p> : (
                <p>Not saved. {edits.kept ? 'What you typed is kept on this device, and we will keep trying.' : 'Please keep this page open.'}{' '}
                  <button onClick={() => void store?.flush()} className="min-h-10 font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">Try again</button></p>
              )}
            </div>
          )}
        </div>}
        {editing ? (
          <>
            <NotesEditor key={edits.version} start={shown} onChange={s => store?.change(s, sections)} />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              {edited ? <button onClick={() => { setRevertError(false); setAsking(true) }} className={head}>Go back to the original</button> : <span />}
              {done}
            </div>
          </>
        ) : (
        <>
        <NoteExtras sessionId={sessionId} sections={shown} onOther={setOther} />
        {shown.length === 0 && edited && (
          <p className="text-[14px] dark:text-white/75 text-gray-700">You have deleted everything here.{' '}
            <button onClick={() => { setRevertError(false); setAsking(true) }} className="min-h-10 font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">Go back to the original</button></p>
        )}
        <div className="space-y-4" hidden={other}>
          {shown.map((s, i) => (
            <div key={i}>
              {s.heading && <p className="text-[calc(0.9375rem*var(--df-scale))] font-semibold dark:text-white/90 text-gray-900 mb-1">{s.heading}</p>}
              <ul className="space-y-1.5 list-disc pl-5 marker:text-brand-500/60">
                {s.points.map((p, j) => (
                  <NotePoint key={`${j}:${p}`} sessionId={sessionId} point={p} source={sourceOn && transcript && madePoints.has(p) ? () => findSource(p) : null} extras={simplerOn} />
                ))}
              </ul>
            </div>
          ))}
        </div>
        </>
        )}
        {remind.length > 0 && (
          <div className="mt-4 rounded-lg border dark:border-brand-500/20 border-brand-200 dark:bg-brand-500/[0.05] bg-brand-50/60 px-3.5 py-2.5">
            <p className="text-[12px] font-semibold dark:text-brand-300 text-brand-700 mb-1">Dates and reminders, in the lecturer&rsquo;s words</p>
            <ul className="space-y-1 list-disc pl-4">
              {remind.map((r, i) => <li key={i} className="text-[13px] leading-relaxed dark:text-white/75 text-gray-800">{r}</li>)}
            </ul>
          </div>
        )}
        <p className="text-[11px] text-gray-500 mt-3">
          Made automatically from the transcript{notes.by === 'device' ? ', on this computer' : ''}{edited ? ', then changed by you' : ''}. Check anything important against your lecture.
        </p>
        {takenDown && !shareMsg && <p className="text-[12px] mt-2 dark:text-white/60 text-gray-600">{groupError('removed')}</p>}
        {(shareId || shareMsg) && (
          <p className="text-[12px] mt-2 dark:text-white/60 text-gray-600" aria-live="polite">
            {shareMsg || <>Shared: anyone with the link can read these notes, not your transcript.{editOn ? ' If you change them, share again to update what they see. ' : ' '}
              <button onClick={stopSharing} className="font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 underline underline-offset-2">Stop sharing</button></>}
          </p>
        )}
        {askAge && <Sheet title="Your date of birth" onClose={() => setAskAge(false)}><AskAge onDone={() => { setAskAge(false); void share() }} /></Sheet>}
        {adding && <AddToGroup sessionId={sessionId} onClose={() => setAdding(false)} />}
        {asking && (
          <Sheet title="Go back to the original notes?" onClose={() => setAsking(false)}>
            <p className="text-[15px] leading-relaxed mb-5">Your changes, and any lines you added, will be deleted for good.</p>
            {revertError && <p role="alert" className="text-[14px] mb-4">That did not work, so your changes are still here. Try again.</p>}
            <div className="flex flex-wrap gap-3">
              <button onClick={goBack} className={primary}>Go back to the original</button>
              <button onClick={() => setAsking(false)} className={quiet}>Keep my changes</button>
            </div>
          </Sheet>
        )}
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
