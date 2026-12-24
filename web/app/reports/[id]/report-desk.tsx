'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { NotesSection } from '@/lib/lectureNotes'
import { card, input, label, primary, Problem, quiet, Waiting } from '@/components/GroupUi'

interface Written { id: string; name: string; blocked: boolean }
interface View {
  about: string | null; reason: string; contact: string | null; signedIn: boolean; at: string; closedAt: string | null
  decisions: { action: string; note: string | null; decided_by: string; created_at: string }[]
  share: { title: string; sections: NotesSection[]; reminders: string[]; hidden: boolean; blocked: boolean } | null
  group: { name: string; hidden: boolean; names: string[]; asks: string[] } | null
  lectures: { id: string; title: string; hidden: boolean; notes: (Written & { sections: NotesSection[]; reminders: string[] })[]; points: (Written & { text: string })[] }[]
}
const NAME = 'demist_report_name'
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

function Notes({ sections, reminders }: { sections: NotesSection[]; reminders: string[] }) {
  return (
    <div className="text-[14px] leading-relaxed space-y-2 break-words">
      {[...sections, ...(reminders.length ? [{ heading: 'Dates and reminders', points: reminders }] : [])].map((s, i) => (
        <div key={i}>{s.heading && <p className="font-semibold">{s.heading}</p>}<ul className="list-disc pl-5">{s.points.map((p, j) => <li key={j}>{p}</li>)}</ul></div>
      ))}
    </div>
  )
}

export function ReportDesk({ id }: { id: string }) {
  const key = useRef('')
  const [v, setV] = useState<View | null>(null)
  const [error, setError] = useState('')
  const [by, setBy] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const call = useCallback(async (body?: Record<string, unknown>) => {
    try {
      const res = await fetch(`/api/reports/${id}`, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { 'x-report-key': key.current, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      const j = await res.json().catch(() => null)
      return res.ok ? { data: j as View, error: '' } : { data: null, error: String(j?.error ?? 'failed') }
    } catch { return { data: null, error: 'failed' } }
  }, [id])
  const load = useCallback(async () => { const r = await call(); if (r.data) { setV(r.data); setError('') } else setError(r.error) }, [call])

  useEffect(() => {
    key.current = window.location.hash.slice(1)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { setBy(localStorage.getItem(NAME) ?? '') } catch {}
    void load()
  }, [load])

  const act = async (action: string, target?: string, sure?: string) => {
    if (busy) return
    if (!by.trim()) { setMsg('Write your name first, so the record shows who decided.'); return }
    if (sure && !window.confirm(sure)) return
    setBusy(true); setMsg('')
    try { localStorage.setItem(NAME, by.trim()) } catch {}
    const r = await call({ action, target, by, note })
    setBusy(false)
    if (r.data) { setV(r.data); setNote(''); setMsg('Done, and written in the record.') }
    else setMsg(r.error === 'note_needed' ? 'Write what you decided and why, then finish.' : 'That did not work. Try again.')
  }
  const Btn = ({ a, t, sure, children }: { a: string; t?: string; sure?: string; children: React.ReactNode }) => <button disabled={busy} onClick={() => void act(a, t, sure)} className={quiet}>{children}</button>
  const forGood = 'This deletes it for good. If it might be needed as evidence, take the lecture down instead. Delete it?'

  return (
    <main className="ph-no-capture min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 px-4 sm:px-6 py-10">
      <div className="max-w-[720px] mx-auto space-y-5">
        {error ? <Problem retry={error === 'not_found' ? undefined : load}>{error === 'not_found' ? 'This link is not complete. Open it again from the email.' : 'This could not be loaded.'}</Problem> : !v ? <Waiting /> : (
          <>
            <header>
              <p className={label}>Report · {when(v.at)} · {v.closedAt ? 'finished' : 'open'}</p>
              <h1 className="text-[24px] font-bold tracking-tight mt-1 break-words">{v.about}</h1>
            </header>
            <section className={`${card} px-5 py-4`}>
              <h2 className="text-[15px] font-semibold mb-1">What they said</h2>
              <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">{v.reason}</p>
              <p className="text-[13px] dark:text-white/65 text-gray-600 mt-2 break-words">From {v.contact ?? (v.signedIn ? 'someone in the group. Do not tell the group.' : 'someone who left no email')}</p>
            </section>
            <section className={`${card} px-5 py-4 text-[14px] leading-relaxed`}>
              <h2 className="text-[15px] font-semibold mb-1">What to do</h2>
              <ol className="list-decimal pl-5 space-y-1">
                <li>If someone may be in danger, call 999.</li>
                <li>If it might be illegal, take it down first and decide after. You can put it back.</li>
                <li>Never copy, screenshot or forward sexual content about a child. Take it down and report it to the police and the Internet Watch Foundation.</li>
                <li>Write what you decided and why, then finish. Reply to the person if they left an email.</li>
              </ol>
            </section>
            <section className={`${card} px-5 py-4 space-y-3`}>
              <label className="block"><span className="block text-[14px] font-medium mb-1">Your name</span><input value={by} onChange={e => setBy(e.target.value)} maxLength={100} className={input} /></label>
              <label className="block"><span className="block text-[14px] font-medium mb-1">What you decided, and why</span><textarea value={note} onChange={e => setNote(e.target.value)} maxLength={2000} rows={3} className={input} /></label>
              {v.closedAt ? <Btn a="reopen">Open this report again</Btn> : <button disabled={busy} onClick={() => void act('close')} className={primary}>Finish this report</button>}
              <p aria-live="polite" className="text-[14px] min-h-[20px]">{msg}</p>
            </section>

            {v.share && (
              <section className={`${card} px-5 py-4 space-y-3`}>
                <h2 className="text-[17px] font-semibold break-words">{v.share.title}{v.share.hidden ? ' (taken down)' : ''}</h2>
                <div className="flex flex-wrap gap-2">
                  {v.share.hidden ? <Btn a="show_share">Put it back</Btn> : <Btn a="hide_share">Take it down</Btn>}
                  {v.share.blocked ? <Btn a="unblock_sharer">Let this person share again</Btn> : <Btn a="block_sharer">Stop this person sharing</Btn>}
                </div>
                <Notes sections={v.share.sections} reminders={v.share.reminders} />
              </section>
            )}
            {v.group && (
              <section className={`${card} px-5 py-4 space-y-3`}>
                <h2 className="text-[17px] font-semibold break-words">Group: {v.group.name}{v.group.hidden ? ' (closed)' : ''}</h2>
                <p className="text-[14px] break-words">Names shown: {v.group.names.join(', ')}{v.group.asks.length ? `. Lectures asked for: ${v.group.asks.join(', ')}` : ''}</p>
                {v.group.hidden ? <Btn a="show_group">Open the group again</Btn> : <Btn a="hide_group" sure="This closes the whole group for everyone in it. You can undo it. Close it?">Close the whole group</Btn>}
              </section>
            )}
            {v.lectures.map(l => (
              <section key={l.id} className={`${card} px-5 py-4 space-y-4`}>
                <h2 className="text-[17px] font-semibold break-words">{l.title}{l.hidden ? ' (taken down)' : ''}</h2>
                {l.hidden ? <Btn a="show_lecture" t={l.id}>Put it back</Btn> : <Btn a="hide_lecture" t={l.id}>Take this lecture down</Btn>}
                {l.notes.map(n => (
                  <div key={n.id} className="border-t dark:border-white/[0.08] border-black/[0.08] pt-3 space-y-3">
                    <p className="text-[14px] font-semibold break-words">Notes by {n.name}</p>
                    <Notes sections={n.sections} reminders={n.reminders} />
                    <div className="flex flex-wrap gap-2">
                      <Btn a="delete_notes" t={n.id} sure={forGood}>Delete only these notes</Btn>
                      {n.blocked ? <Btn a="unblock_notes" t={n.id}>Let this person share again</Btn> : <Btn a="block_notes" t={n.id}>Stop this person sharing</Btn>}
                    </div>
                  </div>
                ))}
                {l.points.map(p => (
                  <div key={p.id} className="border-t dark:border-white/[0.08] border-black/[0.08] pt-3 space-y-3">
                    <p className="text-[14px] break-words"><span className="font-semibold">Added by {p.name}:</span> {p.text}</p>
                    <div className="flex flex-wrap gap-2">
                      <Btn a="delete_point" t={p.id} sure={forGood}>Delete only this point</Btn>
                      {p.blocked ? <Btn a="unblock_point" t={p.id}>Let this person share again</Btn> : <Btn a="block_point" t={p.id}>Stop this person sharing</Btn>}
                    </div>
                  </div>
                ))}
              </section>
            ))}
            {!v.share && !v.group && <p className="text-[15px]">What was reported is not there any more. Its owner deleted it.</p>}
            {v.decisions.length > 0 && (
              <section className={`${card} px-5 py-4`}>
                <h2 className="text-[15px] font-semibold mb-2">Record</h2>
                <ul className="space-y-2 text-[14px]">{v.decisions.map((d, i) => <li key={i} className="break-words">{when(d.created_at)}, {d.decided_by}: {d.action}{d.note ? `. ${d.note}` : ''}</li>)}</ul>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  )
}
