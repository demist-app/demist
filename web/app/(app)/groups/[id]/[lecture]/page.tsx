'use client'

// Class notes: everyone's notes from one lecture as one page. Always readable:
// before the notes are combined, or if combining fails, each person's points
// are simply shown in turn.
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { capture, reportWriteFailure } from '@/lib/analytics'
import { collidesWith } from '@/lib/termSimilarity'
import { groupAction, groupError, groupRead, type SectionAsk, type SheetView } from '@/lib/groups'
import { PaywallModal } from '@/components/PaywallModal'
import { ReadAloudButton } from '@/components/ReadAloudButton'
import { AskMore } from '@/components/GroupAsks'
import { Report } from '@/components/GroupReport'
import { card, day, input, label, link, primary, Problem, quiet, Sheet, Waiting } from '@/components/GroupUi'

function asText(v: SheetView): string {
  const out = [`${v.title} (${day(v.heldAt)})`, `${v.groupName}, notes from ${v.people} ${v.people === 1 ? 'person' : 'people'}`, '']
  if (v.reminders.length) out.push('Dates and reminders, in the lecturer’s words', ...v.reminders.map(r => `- ${r}`), '')
  for (const [i, s] of v.sections.entries()) {
    if (s.heading) out.push(s.heading)
    for (const p of s.points) { out.push(`- ${p.text}`); for (const a of p.also) out.push(`  - ${a}`); for (const c of p.conflict) out.push(`  - Check this. Someone else wrote: ${c}`) }
    for (const a of v.asks ?? []) if (a.section === i) for (const p of a.points) out.push(`- Added: ${p.text}`)
    out.push('')
  }
  if (v.words.length) out.push('Words', ...v.words.map(w => `${w.term}: ${w.definition}`), '')
  out.push('Made from students’ own notes. Check anything important against your course materials.')
  return out.join('\n')
}

// Two questions can end up in one part when notes are combined again: the
// first shows there, the other below.
const shownAsk = (v: SheetView, a: SectionAsk) => a.section !== null && v.asks?.find(x => x.section === a.section) === a

export default function ClassNotesPage() {
  const { id, lecture } = useParams<{ id: string; lecture: string }>()
  const router = useRouter()
  const [v, setV] = useState<SheetView | null>(null)
  const [error, setError] = useState('')
  const [combining, setCombining] = useState<'no' | 'yes' | 'failed'>('no')
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState<'report' | 'rename' | 'withdraw' | 'paywall' | null>(null)
  const [title, setTitle] = useState('')
  const started = useRef(false)
  const viewed = useRef(false)

  const load = useCallback(async () => {
    const { data, error: e } = await groupRead<SheetView>(`lecture=${encodeURIComponent(lecture)}`)
    if (data) { setV(data); setTitle(data.title); setError('') } else setError(e ?? 'failed')
    return data
  }, [lecture])

  useEffect(() => {
    let gone = false
    void (async () => {
      let data = await load()
      if (data && !viewed.current) { viewed.current = true; capture('class_sheet_viewed', { people: data.people, contributed: !!data.mine, locked: data.locked }) }
      if (gone || !data?.stale || data.locked || started.current) return
      started.current = true
      setCombining('yes')
      // Someone else may already be combining: wait for theirs instead.
      for (let i = 0; i < 8 && !gone; i++) {
        const { data: r, error: e } = await createClient().functions.invoke('class-sheet', { body: { lecture_id: lecture } })
        if (e || (r && !r.ok && r.reason !== 'building')) break
        if (r?.ok) { data = await load(); break }
        await new Promise(res => setTimeout(res, 5000))
      }
      if (!gone) setCombining(data?.stale ? 'failed' : 'no')
      started.current = false
    })()
    return () => { gone = true }
  }, [load, lecture])

  const say = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 4000) }

  // Into the student's own glossary, so they come up in flashcards. Words
  // they already have are left alone.
  const saveWords = async () => {
    if (!v) return
    const sb = createClient()
    const { data: { session } } = await sb.auth.getSession()
    if (!session) return
    const { data: have, error: e } = await sb.from('terms').select('term').eq('user_id', session.user.id)
    if (e) { say('Could not read your glossary. Try again.'); return }
    const mine = (have ?? []).map(t => t.term as string)
    const fresh = v.words.filter(w => !collidesWith(w.term, mine))
    if (!fresh.length) { say('You already have all of these words.'); return }
    const { error: w } = await sb.from('terms').insert(fresh.map(x => ({ user_id: session.user.id, term: x.term, definition: x.definition, subject: v.groupName })))
    if (reportWriteFailure('class_sheet.words', w)) { say('Could not add the words. Try again.'); return }
    capture('class_sheet_words_added', { words: fresh.length })
    say(`Added ${fresh.length} word${fresh.length === 1 ? '' : 's'} to your glossary.`)
  }

  return (
    <main className="ph-no-capture min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 nav-bottom-pad">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-6">
        <Link href={`/groups/${id}`} className={`${link} print:hidden`}>← {v?.groupName ?? 'Group'}</Link>
        {error ? <Problem retry={['not_found', 'removed', 'blocked', 'too_young', 'age_unknown'].includes(error) ? undefined : () => void load()}>{groupError(error)}</Problem> : !v ? <div className="mt-6"><Waiting /></div> : (
          <>
            <h1 className="text-[28px] font-bold tracking-tight leading-tight mt-3 break-words">{v.title}</h1>
            <p className="text-[14px] dark:text-white/65 text-gray-600 mt-1">
              {day(v.heldAt)} · from {v.people === 1 ? 'one person’s' : `${v.people} people’s`} notes{v.names.length ? `: ${v.names.join(', ')}${v.names.length < v.people ? ' and classmates' : ''}` : ''}
            </p>
            {v.locked ? (
              <div className={`${card} px-6 py-8 mt-6`}>
                <p className="text-[16px] font-semibold mb-1.5">These notes are from earlier in the term</p>
                <p className="text-[15px] leading-relaxed dark:text-white/70 text-gray-700 mb-5">Free shows recent class notes. Pro keeps the whole term, for this and all your own lectures.</p>
                <button onClick={() => setOpen('paywall')} className={primary}>See Pro</button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 print:hidden">
                  <ReadAloudButton text={asText(v)} label="Read these notes aloud" />
                  <button className={link} onClick={async () => { try { await navigator.clipboard.writeText(asText(v)); capture('class_sheet_copied', {}); say('Copied.') } catch { say('Copying is blocked here. You can print instead.') } }}>Copy</button>
                  <button className={link} onClick={() => { capture('class_sheet_printed', {}); window.print() }}>Print</button>
                  {v.mine && <button className={link} onClick={() => setOpen('rename')}>Rename</button>}
                  {v.mine && <button className={link} onClick={() => setOpen('withdraw')}>Take my notes back</button>}
                </div>
                <p aria-live="polite" className="min-h-[20px] mt-2 text-[14px] dark:text-brand-200 text-brand-800 print:hidden">
                  {msg || (combining === 'yes' ? 'Combining everyone’s notes. You can start reading.' : combining === 'failed' ? 'The notes could not be combined just now, so each person’s are shown in turn.' : '')}
                </p>

                {v.reminders.length > 0 && (
                  <section className="mt-4 rounded-2xl border dark:border-brand-500/20 border-brand-200 dark:bg-brand-500/[0.05] bg-brand-50/60 px-5 py-4">
                    <h2 className="text-[14px] font-semibold dark:text-brand-300 text-brand-700 mb-1.5">Dates and reminders, in the lecturer&rsquo;s words</h2>
                    <ul className="space-y-1 list-disc pl-5">{v.reminders.map((r, i) => <li key={i} className="text-[15px] leading-relaxed dark:text-white/85 text-gray-800">{r}</li>)}</ul>
                  </section>
                )}

                <article className={`${card} px-5 sm:px-7 py-6 mt-4 space-y-6`}>
                  {v.sections.map((s, i) => (
                    <section key={i}>
                      {s.heading && <h2 className="text-[17px] font-semibold mb-2">{s.heading}</h2>}
                      <ul className="space-y-2.5 list-disc pl-5 marker:text-brand-500/60">
                        {s.points.map((p, j) => (
                          <li key={j} className="text-[calc(0.9375rem*var(--df-scale))] leading-relaxed dark:text-white/85 text-gray-800">
                            {p.text}
                            {v.people > 1 && p.by.length > 1 && <span className="ml-2 whitespace-nowrap text-[12px] dark:text-white/55 text-gray-600">in {p.by.length} of {v.people} notes</span>}
                            {p.also.map((a, k) => <span key={k} className="block mt-1 dark:text-white/70 text-gray-700">Also: {a}</span>)}
                            {p.conflict.length > 0 && (
                              <span className="block mt-1.5 rounded-xl border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-[14px]">
                                <strong className="font-semibold">Check this.</strong> Someone else wrote: {p.conflict.join(' / ')}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                      {v.asks && <AskMore lectureId={v.id} sectionKey={v.keys[i] || null} ask={v.asks.find(a => a.section === i) ?? null} agreed={v.agreed} owner={v.owner} reload={load} say={say} />}
                    </section>
                  ))}
                </article>
                {/* Asked about notes that have since been taken back. The answers still stand. */}
                {v.asks?.some(a => !shownAsk(v, a) && a.points.length > 0) && (
                  <section className="mt-6">
                    <h2 className={label}>Added by classmates</h2>
                    {v.asks.filter(a => !shownAsk(v, a) && a.points.length > 0).map(a => <AskMore key={a.id} lectureId={v.id} sectionKey={null} ask={a} agreed={v.agreed} owner={v.owner} reload={load} say={say} />)}
                  </section>
                )}

                {v.words.length > 0 && (
                  <section className="mt-8">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <h2 className={label}>Words from this lecture ({v.words.length})</h2>
                      <button onClick={saveWords} className={`${link} print:hidden`}>Add to my glossary</button>
                    </div>
                    <dl className={`${card} divide-y dark:divide-white/[0.05] divide-black/[0.06]`}>
                      {v.words.map(w => (
                        <div key={w.term} className="px-5 py-3">
                          <dt className="text-[15px] font-semibold">{w.term}</dt>
                          <dd className="text-[14px] leading-relaxed dark:text-white/75 text-gray-700 mt-0.5">{w.definition}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}
                <p className="text-[13px] dark:text-white/55 text-gray-600 mt-6 leading-relaxed">
                  Made from students&rsquo; own notes, so more than one person can be wrong about the same thing. Check anything important against your course materials.
                </p>
              </>
            )}
            <button onClick={() => setOpen('report')} className={`${link} mt-4 print:hidden`}>Report a problem</button>

            {open === 'report' && <Report groupId={v.groupId} lectureId={v.id} onClose={() => setOpen(null)} />}
            {open === 'paywall' && <PaywallModal source="class_sheet_locked" onClose={() => setOpen(null)} />}
            {open === 'rename' && (
              <Sheet title="Rename this lecture" onClose={() => setOpen(null)}>
                <form className="space-y-4" onSubmit={async e => { e.preventDefault(); const { error: er } = await groupAction('rename_lecture', { lectureId: v.id, title }); setOpen(null); if (er) say(groupError(er)); else void load() }}>
                  <input autoFocus value={title} onChange={e => setTitle(e.target.value)} maxLength={200} aria-label="Lecture name" className={input} />
                  <button disabled={!title.trim()} className={`${primary} w-full`}>Save</button>
                </form>
              </Sheet>
            )}
            {open === 'withdraw' && (
              <Sheet title="Take your notes back?" onClose={() => setOpen(null)}>
                <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700 mb-5">
                  Your notes leave this page straight away. {v.people === 1 ? 'You are the only one who added notes, so the lecture will go from the group.' : 'Notes from everyone else stay.'} Your own copy is not touched.
                </p>
                <button className={quiet} onClick={async () => {
                  const { error: er } = await groupAction('withdraw', { lectureId: v.id })
                  setOpen(null)
                  if (er) say(groupError(er)); else if (v.people === 1) router.replace(`/groups/${id}`); else { await load(); say('Your notes are gone from this page.') }
                }}>Take my notes back</button>
              </Sheet>
            )}
          </>
        )}
      </div>
    </main>
  )
}
