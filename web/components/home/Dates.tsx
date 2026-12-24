'use client'

// Dates things are due. A date found in a lecture is offered, never added: the
// lecturer's own sentence is shown, the guessed day can be changed, and "Not a
// deadline" is remembered so the same sentence is not offered again.
//
// This is WHEN things are due. My Space (components there) is what the student
// means to do on which day. Two different questions, so nothing is copied
// between them: a copy ticked off in one place would still be waiting in the other.

import { useState } from 'react'
import Link from 'next/link'
import { capture } from '@/lib/analytics'
import { dueWords, inOrder, type Deadline, type Suggestion } from '@/lib/deadlines'
import { addDeadline, changeDeadline, removeDeadline } from '@/lib/studyPlan'
import { input, link, primary, quiet, Sheet } from '@/components/GroupUi'

type SetDates = React.Dispatch<React.SetStateAction<Deadline[] | null>>
const field = 'text-[13px] font-medium dark:text-white/80 text-gray-800 block mb-1'
const muted = 'text-[13px] dark:text-white/65 text-gray-600 leading-relaxed'
const NOT_SAVED = 'That was not saved. Check your connection and try again.'

const put = (setDates: SetDates, d: Deadline) => setDates(prev => [...(prev ?? []).filter(x => x.id !== d.id), d])

// Held by Home, not the card: ticking the last date takes the card away, and
// Undo has to outlive it.
export function useChanges(setDates: SetDates) {
  const [message, setMessage] = useState('')
  const [undo, setUndo] = useState<(() => Promise<boolean>) | null>(null)
  const say = (text: string, back?: () => Promise<boolean>) => { setMessage(text); setUndo(() => back ?? null) }
  const change = async (d: Deadline, patch: Partial<Pick<Deadline, 'title' | 'due_on' | 'status'>>, said = ''): Promise<boolean> => {
    if (!await changeDeadline(d.id, patch)) { say(NOT_SAVED); return false }
    put(setDates, { ...d, ...patch })
    say(said, said ? async () => { const was = { title: d.title, due_on: d.due_on, status: d.status }; if (!await changeDeadline(d.id, was)) return false; put(setDates, d); return true } : undefined)
    return true
  }
  const remove = async (d: Deadline) => {
    if (!await removeDeadline(d.id)) { say(NOT_SAVED); return }
    setDates(prev => (prev ?? []).filter(x => x.id !== d.id))
    capture('deadline_removed', {})
    say(`Deleted ${d.title}.`, async () => { const back = await addDeadline(d); if (back) put(setDates, back); return !!back })
  }
  const status = (
    <p aria-live="polite" className={`${muted} ${message ? 'mt-2' : ''}`}>
      {message}{undo && <> <button className={`${link} min-h-10`} onClick={() => void undo().then(ok => say(ok ? '' : NOT_SAVED))}>Undo</button></>}
    </p>
  )
  return { change, remove, say, status }
}

function Tick({ d, onTick }: { d: Deadline; onTick: () => void }) {
  const done = d.status === 'done'
  return (
    <button onClick={onTick} aria-label={done ? `${d.title}: not done after all` : `${d.title}: done`} className="shrink-0 w-10 h-10 -ml-2.5 flex items-center justify-center">
      <span className={`w-5 h-5 rounded-md border flex items-center justify-center text-[13px] leading-none ${done ? 'bg-brand-600 border-brand-600 text-white' : 'dark:border-white/40 border-black/40'}`} aria-hidden>{done ? '✓' : ''}</span>
    </button>
  )
}

export function DatesCard({ className, today, open, suggestion, setDates, change, onAll }: {
  className: string; today: string; open: Deadline[]; suggestion: Suggestion | null; setDates: SetDates
  change: ReturnType<typeof useChanges>['change']; onAll: () => void
}) {
  return (
    <section className={className}>
      <h2 className="text-[15px] font-semibold">Coming up</h2>
      {open.length > 0 && (
        <ul className="mt-1">
          {open.slice(0, 3).map(d => (
            <li key={d.id} className="flex items-center gap-1">
              <Tick d={d} onTick={() => { capture('deadline_done', { from: 'home' }); void change(d, { status: 'done' }, `Done: ${d.title}.`) }} />
              <span className="flex-1 min-w-0 truncate text-[14px]">{d.title}</span>
              <span className="shrink-0 text-[13px] dark:text-white/65 text-gray-600">{dueWords(d.due_on, today)}</span>
            </li>
          ))}
        </ul>
      )}
      {open.length > 3 && <button onClick={onAll} className={`${link} min-h-10`}>{open.length - 3} more</button>}
      {suggestion && <Offer key={suggestion.key} s={suggestion} today={today} setDates={setDates} divided={open.length > 0} />}
    </section>
  )
}

function Offer({ s, today, setDates, divided }: { s: Suggestion; today: string; setDates: SetDates; divided: boolean }) {
  const [title, setTitle] = useState(s.title)
  const [due, setDue] = useState(s.due ?? '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const answer = async (yes: boolean) => {
    if (busy || (yes && !title.trim())) return
    setBusy(true); setFailed(false)
    // A refusal keeps a code for the sentence and none of its words.
    const row = await addDeadline(yes
      ? { key: s.key, session_id: s.session_id, title: title.trim().slice(0, 200), quote: s.quote.slice(0, 400), module: s.module?.slice(0, 120) ?? null, due_on: due || null }
      : { key: s.key, session_id: s.session_id, title: 'Not a deadline', status: 'hidden' })
    setBusy(false)
    if (!row) { setFailed(true); return }
    capture(yes ? 'deadline_added' : 'deadline_refused', yes ? { from: 'lecture', guessed: !!s.due, changed: (s.due ?? '') !== due, dated: !!due } : { guessed: !!s.due })
    put(setDates, row)
  }
  return (
    <div className={divided ? 'mt-2 pt-3 border-t dark:border-white/[0.07] border-black/[0.08]' : 'mt-1'}>
      <p className="text-[14px] leading-relaxed break-words">Your lecturer said: “{s.quote}” Add it to your list?</p>
      <div className="mt-3 grid gap-3 min-[420px]:grid-cols-[1fr_auto]">
        <div><label htmlFor="offer-title" className={field}>What</label><input id="offer-title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} className={input} /></div>
        <div><label htmlFor="offer-due" className={field}>Due</label><input id="offer-due" type="date" value={due} min={today} onChange={e => setDue(e.target.value)} className={input} /></div>
      </div>
      <p className={`${muted} mt-2`}>{s.due ? 'The day is a guess from that sentence, so check it.' : 'No clear day was said. Add one if you know it.'}</p>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button disabled={busy || !title.trim()} onClick={() => void answer(true)} className={primary}>Add</button>
        <button disabled={busy} onClick={() => void answer(false)} className={quiet}>Not a deadline</button>
      </div>
      <p role="alert" className={failed ? `${muted} mt-2` : 'sr-only'}>{failed ? NOT_SAVED : ''}</p>
    </div>
  )
}

export function DatesSheet({ today, dates, setDates, onClose }: { today: string; dates: Deadline[]; setDates: SetDates; onClose: () => void }) {
  const { change, remove, say, status } = useChanges(setDates)
  const [editing, setEditing] = useState<string | null>(null)
  const open = inOrder(dates), done = dates.filter(d => d.status === 'done').reverse()
  return (
    <Sheet title="Your dates" onClose={onClose}>
      <p className={`${muted} -mt-2 mb-4`}>When things are due. To plan what to do today, use <Link href="/space" className="underline underline-offset-2">My Space</Link>.</p>
      <ul className="space-y-1">
        {open.map(d => editing === d.id ? (
          <li key={d.id}>
            <Form title={d.title} due={d.due_on ?? ''} save="Save" onCancel={() => setEditing(null)}
              onSave={async (title, due) => { const ok = await change(d, { title, due_on: due }); if (ok) setEditing(null); return ok }} />
          </li>
        ) : (
          <li key={d.id} className="flex items-start gap-1 py-1">
            <Tick d={d} onTick={() => { capture('deadline_done', { from: 'list' }); void change(d, { status: 'done' }, `Done: ${d.title}.`) }} />
            <div className="flex-1 min-w-0 pt-2">
              <p className="text-[15px] font-medium leading-snug break-words">{d.title}</p>
              <p className={muted}>{dueWords(d.due_on, today)}{d.module ? `, ${d.module}` : ''}</p>
              {d.quote && <p className={`${muted} break-words mt-0.5`}>“{d.quote}”</p>}
              <div className="flex gap-3">
                <button className={`${link} min-h-10`} onClick={() => setEditing(d.id)} aria-label={`Change ${d.title}`}>Change</button>
                <button className={`${link} min-h-10`} onClick={() => void remove(d)} aria-label={`Delete ${d.title}`}>Delete</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {!open.length && <p className={`${muted} mb-3`}>Nothing here yet. When a lecturer says something is due, Demist offers it on Home.</p>}
      {status}
      <div className="mt-4 pt-4 border-t dark:border-white/[0.07] border-black/[0.08]">
        <h3 className="text-[15px] font-semibold mb-3">Add a date</h3>
        <Form title="" due="" save="Add" onSave={async (title, due) => {
          const row = await addDeadline({ title, due_on: due })
          if (!row) { say(NOT_SAVED); return false }
          put(setDates, row); say(`Added ${title}.`); capture('deadline_added', { from: 'hand', dated: !!due })
          return true
        }} />
      </div>
      {done.length > 0 && (
        <details className="mt-5">
          <summary className={`${link} cursor-pointer min-h-10`}>Done ({done.length})</summary>
          <ul>{done.slice(0, 50).map(d => (
            <li key={d.id} className="flex items-center gap-1">
              <Tick d={d} onTick={() => void change(d, { status: 'open' })} />
              <span className="flex-1 min-w-0 truncate text-[14px] dark:text-white/65 text-gray-600">{d.title}</span>
              <button className={`${link} min-h-10`} onClick={() => void remove(d)} aria-label={`Delete ${d.title}`}>Delete</button>
            </li>
          ))}</ul>
        </details>
      )}
    </Sheet>
  )
}

function Form({ title: t0, due: d0, save, onSave, onCancel }: { title: string; due: string; save: string; onSave: (title: string, due: string | null) => Promise<boolean>; onCancel?: () => void }) {
  const [title, setTitle] = useState(t0)
  const [due, setDue] = useState(d0)
  const [busy, setBusy] = useState(false)
  const id = t0 ? 'edit' : 'new'
  return (
    <form className="pb-2" onSubmit={async e => {
      e.preventDefault()
      if (busy || !title.trim()) return
      setBusy(true)
      const ok = await onSave(title.trim(), due || null)
      setBusy(false)
      if (ok && !onCancel) { setTitle(''); setDue('') }
    }}>
      <div className="grid gap-3 min-[420px]:grid-cols-[1fr_auto]">
        <div><label htmlFor={`date-title-${id}`} className={field}>What</label><input id={`date-title-${id}`} value={title} maxLength={200} onChange={e => setTitle(e.target.value)} className={input} /></div>
        <div><label htmlFor={`date-due-${id}`} className={field}>Due (if you know)</label><input id={`date-due-${id}`} type="date" value={due} onChange={e => setDue(e.target.value)} className={input} /></div>
      </div>
      <div className="flex items-center gap-2 mt-3">
        <button type="submit" disabled={busy || !title.trim()} className={quiet}>{save}</button>
        {onCancel && <button type="button" onClick={onCancel} className={`${link} px-3 min-h-10`}>Cancel</button>}
      </div>
    </form>
  )
}
