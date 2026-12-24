'use client'

// Asking the group: "did anyone get this lecture?" on the group page, and
// "can anyone add more on this?" under a part of the class notes. Not a chat:
// the only thing anyone writes is a point that answers a question.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { groupAction, groupError, POINT_MAX, type GroupView, type LectureAsk, type SectionAsk } from '@/lib/groups'
import { AddToGroup, ShareRules } from '@/components/AddToGroup'
import { card, day, input, label, link, primary, quiet, Sheet, Waiting } from '@/components/GroupUi'

const failed = 'text-[14px] text-red-700 dark:text-red-300'
const heldDay = (d: string) => day(`${d}T12:00:00Z`)

export function AskForLecture({ g, onClose, onAsked }: { g: GroupView; onClose: () => void; onAsked: () => void }) {
  const today = new Date().toLocaleDateString('en-CA')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(today)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const here = g.lectures.filter(l => new Date(l.heldAt).toLocaleDateString('en-CA') === date)
  return (
    <Sheet title="Ask for a lecture" onClose={onClose}>
      <form className="space-y-4" onSubmit={async e => {
        e.preventDefault()
        if (busy) return
        setBusy(true); setError('')
        const { error: er } = await groupAction('ask_lecture', { groupId: g.id, title, date })
        if (er) { setError(groupError(er)); setBusy(false) } else onAsked()
      }}>
        <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700">Your group will see that you are looking for this lecture, and can add their notes for it.</p>
        <label className="block"><span className={`${label} block mb-1.5`}>Which lecture</span>
          <input autoFocus value={title} onChange={e => setTitle(e.target.value)} maxLength={200} placeholder="The one on memory" className={input} /></label>
        <label className="block"><span className={`${label} block mb-1.5`}>Date</span>
          <input type="date" required max={today} value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
        {here.length > 0 && (
          <p className="text-[14px] leading-relaxed dark:text-white/75 text-gray-700">
            Already here from that day: {here.map((l, i) => <span key={l.id}>{i ? ', ' : ''}<Link href={`/groups/${g.id}/${l.id}`} className="underline underline-offset-2">{l.title}</Link></span>)}
          </p>
        )}
        {error && <p role="alert" className={failed}>{error}</p>}
        <button disabled={busy || !title.trim() || !date} className={`${primary} w-full`}>{busy ? 'Asking…' : 'Ask the group'}</button>
      </form>
    </Sheet>
  )
}

interface Own { id: string; title: string; startedAt: string }
/** Someone has it: one of their Demist lectures from around that day, or typed. */
function Answer({ ask, onClose, onType }: { ask: LectureAsk; onClose: () => void; onType: () => void }) {
  const [own, setOwn] = useState<Own[] | null | 'failed'>(null)
  const [adding, setAdding] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    const at = Date.parse(`${ask.heldOn}T12:00:00Z`)
    void createClient().from('sessions').select('id, name, subject, started_at').not('summary', 'is', null)
      .gte('started_at', new Date(at - 36 * 3_600_000).toISOString()).lte('started_at', new Date(at + 36 * 3_600_000).toISOString()).order('started_at').limit(20)
      .then(({ data, error }) => { if (!gone) setOwn(error ? 'failed' : (data ?? []).map(s => ({ id: s.id, title: s.name || s.subject || 'Lecture', startedAt: s.started_at }))) })
    return () => { gone = true }
  }, [ask.heldOn])
  if (adding) return <AddToGroup sessionId={adding} onClose={onClose} />
  return (
    <Sheet title="Add your notes" onClose={onClose}>
      <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700 mb-4">For {ask.title}, {heldDay(ask.heldOn)}.</p>
      {own === null ? <Waiting /> : (
        <div className="flex flex-col gap-2">
          {own === 'failed' ? <p role="alert" className={failed}>Your own lectures could not be loaded. You can still type or paste notes.</p>
            : own.length > 0 && <p className={label}>Your lectures from around then</p>}
          {own !== 'failed' && own.map(o => <button key={o.id} onClick={() => setAdding(o.id)} className={`${quiet} text-left`}>{o.title}, {day(o.startedAt)}</button>)}
          <button onClick={onType} className={`${quiet} text-left`}>Type or paste notes</button>
        </div>
      )}
    </Sheet>
  )
}

export function LectureAsks({ g, act, reload, onType }: {
  g: GroupView; act: (action: string, body: Record<string, unknown>, then: string) => Promise<boolean>; reload: () => void; onType: (ask: LectureAsk) => void
}) {
  const [answering, setAnswering] = useState<LectureAsk | null>(null)
  if (!g.asks?.length) return null
  return (
    <section className="mt-5">
      <h2 className={`${label} mb-3`}>Did anyone get this?</h2>
      <ul className="space-y-2.5">
        {g.asks.map(a => (
          <li key={a.id} className={`${card} px-5 py-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2`}>
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold break-words">{a.title}</span>
              <span className="block text-[13px] dark:text-white/60 text-gray-600 mt-0.5">
                {heldDay(a.heldOn)} · {a.answer ? 'Someone has added notes for it' : a.mine ? 'You asked for this' : `${a.by ?? 'A classmate'} is looking for it`}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {a.answer ? (
                <>
                  <Link href={`/groups/${g.id}/${a.answer.id}`} className={quiet}>Read {a.answer.title.length > 30 ? 'the notes' : a.answer.title}</Link>
                  <button className={`${link} min-h-[40px]`} onClick={() => act('not_this', { requestId: a.id }, 'Your question is open again.')}>Not the one I meant</button>
                </>
              ) : (
                <>
                  {!a.mine && <button className={quiet} onClick={() => setAnswering(a)}>Add my notes</button>}
                  {(a.mine || g.owner) && <button className={`${link} min-h-[40px]`} onClick={() => act('remove_ask', { requestId: a.id }, 'Taken off the list.')}>{a.mine ? 'I have it now' : 'Remove'}</button>}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {answering && <Answer ask={answering} onClose={() => { setAnswering(null); reload() }} onType={() => { onType(answering); setAnswering(null) }} />}
    </section>
  )
}

/** Under one part of the class notes, or on its own when that part has gone. */
export function AskMore({ lectureId, sectionKey, ask, agreed, owner, reload, say }: {
  lectureId: string; sectionKey: string | null; ask: SectionAsk | null; agreed: boolean; owner: boolean; reload: () => Promise<unknown>; say: (m: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [agree, setAgree] = useState(agreed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = async (action: string, body: Record<string, unknown>, then: string) => {
    if (busy) return
    setBusy(true)
    const { error: e } = await groupAction(action, body)
    if (e) say(groupError(e)); else { await reload(); say(then) }
    setBusy(false)
  }
  if (!ask) return sectionKey ? (
    <button disabled={busy} className={`${link} mt-2 min-h-[40px] print:hidden`} onClick={() => act('ask_more', { lectureId, key: sectionKey }, 'Asked. Your group will see it here.')}>I missed this bit</button>
  ) : null
  const canRemove = owner || (ask.mine && !ask.points.some(p => !p.mine))
  return (
    <div className="mt-3 rounded-2xl border dark:border-brand-500/20 border-brand-200 dark:bg-brand-500/[0.05] bg-brand-50/60 px-4 py-3">
      <p className="text-[14px] font-semibold dark:text-brand-200 text-brand-800">Can anyone add more on this?</p>
      {ask.points.length > 0 && (
        <ul className="mt-2 space-y-2">
          {ask.points.map(p => (
            <li key={p.id} className="text-[calc(0.9375rem*var(--df-scale))] leading-relaxed dark:text-white/85 text-gray-800 break-words" dir="auto">
              {p.text} <span className="text-[12px] dark:text-white/55 text-gray-600">added by {p.mine ? 'you' : p.by ?? 'a classmate'}</span>
              {(p.mine || owner) && <button disabled={busy} className={`${link} ml-1 min-h-[40px] print:hidden`} onClick={() => act('remove_point', { pointId: p.id }, 'Taken off.')}>{p.mine ? 'Take back' : 'Remove'}</button>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-x-4 print:hidden">
        <button className={`${link} min-h-[40px]`} onClick={() => { setError(''); setAgree(agreed); setOpen(true) }}>Add a point</button>
        {canRemove && <button disabled={busy} className={`${link} min-h-[40px]`} onClick={() => act('remove_ask', { requestId: ask.id }, 'Question taken off.')}>{ask.mine ? 'I have what I need' : 'Remove'}</button>}
      </div>
      {open && (
        <Sheet title="Add a point" onClose={() => setOpen(false)}>
          <form className="space-y-4" onSubmit={async e => {
            e.preventDefault()
            if (busy) return
            setBusy(true); setError('')
            const { error: er } = await groupAction('add_point', { requestId: ask.id, text, agree })
            setBusy(false)
            if (er) { setError(groupError(er)); return }
            setOpen(false); setText(''); await reload(); say('Added.')
          }}>
            <label className="block"><span className={`${label} block mb-1.5`}>What you have on this</span>
              <textarea autoFocus value={text} onChange={e => setText(e.target.value)} maxLength={POINT_MAX} rows={4} dir="auto" className={input} /></label>
            <p className="text-[13px] dark:text-white/65 text-gray-600">Everyone in the group can read it. You can take it back at any time.</p>
            {!agreed && <ShareRules checked={agree} onChange={setAgree} />}
            {error && <p role="alert" className={failed}>{error}</p>}
            <button disabled={busy || !agree || text.trim().length < 3} className={`${primary} w-full`}>{busy ? 'Adding…' : 'Add'}</button>
          </form>
        </Sheet>
      )}
    </div>
  )
}
