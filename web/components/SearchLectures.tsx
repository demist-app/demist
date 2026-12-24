'use client'

// Search across every lecture, at the top of History (switch: search). Runs
// in this browser: what is typed here is never sent or recorded anywhere,
// which is also why the whole block is marked ph-no-capture.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { groundedNotes, parseNotes, type NotesSection } from '@/lib/lectureNotes'
import { readEdit } from '@/lib/noteEdits'
import { readAll } from '@/lib/readAll'
import { prepare, searchLectures, type Marks, type SearchDoc, type SearchTab } from '@/lib/searchLectures'
import { useFeature } from '@/lib/useFeature'
import { PaywallModal } from '@/components/PaywallModal'
import { card, day, input, link, quiet } from '@/components/GroupUi'

interface Known { id: string; name: string | null; subject: string | null; transcript: string | null }
interface Row { id: string; name: string | null; subject: string | null; started_at: string; summary: string | null }
const TAB_NAMES: Record<SearchTab, string> = { notes: 'Notes', words: 'Words', transcript: 'Transcript' }
// Transcripts can be 150,000 characters: a few at a time, so results start
// arriving on a slow connection.
const BATCH = 5
const SHOWN = 20

const Marked = ({ text, marks }: { text: string; marks: Marks }) => (
  <>
    {marks.map(([s, e], i) => (
      <span key={i}>{text.slice(marks[i - 1]?.[1] ?? 0, s)}<mark className="rounded px-0.5 bg-brand-200 text-gray-900 dark:bg-brand-400/40 dark:text-white">{text.slice(s, e)}</mark></span>
    ))}
    {text.slice(marks[marks.length - 1]?.[1] ?? 0)}
  </>
)

/** known: the lectures History has already loaded, so they are not fetched twice. */
export function SearchLectures({ known, historyDays, onActive }: { known: Known[]; historyDays: number | null; onActive: (searching: boolean) => void }) {
  const [text, setText] = useState('')
  const query = useDeferredValue(text)
  const editsOn = useFeature('edit_notes')
  const [docs, setDocs] = useState<SearchDoc[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [state, setState] = useState<'idle' | 'reading' | 'ready' | 'failed'>('idle')
  const [attempt, setAttempt] = useState(0)
  const [shown, setShown] = useState(SHOWN)
  const [paywall, setPaywall] = useState(false)
  const searching = text.trim() !== ''

  // Nothing is read until the first letter, and it is read again if a
  // lecture is renamed or deleted in the meantime.
  const [wanted, setWanted] = useState(false)
  const version = known.map(k => `${k.id}${k.name ?? ''}`).join('|')
  const knownRef = useRef(known)
  useEffect(() => { knownRef.current = known }, [known])

  useEffect(() => {
    if (!wanted) return
    let gone = false
    void (async () => {
      setState('reading'); setDocs([]); setTotal(null)
      const sb = createClient()
      const { data: { session } } = await sb.auth.getSession()
      if (gone) return
      if (!session) { setState('failed'); return }
      const uid = session.user.id
      const [rows, words, edits] = await Promise.all([
        readAll<Row>((a, b) => sb.from('sessions').select('id, name, subject, started_at, summary').eq('user_id', uid).order('started_at', { ascending: false }).order('id').range(a, b), 200),
        readAll<{ session_id: string; term: string; definition: string }>((a, b) => sb.from('terms').select('session_id, term, definition').eq('user_id', uid).not('session_id', 'is', null).order('id').range(a, b)),
        editsOn ? readAll<{ session_id: string; doc: unknown }>((a, b) => sb.from('note_edits').select('session_id, doc').order('session_id').range(a, b), 200) : [],
      ])
      if (gone) return
      if (!rows || !words || !edits) { setState('failed'); return }
      setTotal(rows.length)
      const wordsOf = new Map<string, { term: string; definition: string }[]>()
      for (const w of words) { const l = wordsOf.get(w.session_id); if (l) l.push(w); else wordsOf.set(w.session_id, [w]) }
      const editOf = new Map(edits.map(e => [e.session_id, readEdit(e.doc)]))
      const have = new Map(knownRef.current.map(k => [k.id, k.transcript]))
      const cutoff = historyDays == null ? 0 : Date.now() - historyDays * 86_400_000
      const asPoints = (s: NotesSection[]) => s.flatMap(x => x.heading ? [x.heading, ...x.points] : x.points)

      // The ones already here first.
      const order = [...rows.filter(r => have.has(r.id)), ...rows.filter(r => !have.has(r.id))]
      let done: SearchDoc[] = []
      for (let i = 0; i < order.length; i += BATCH) {
        const batch = order.slice(i, i + BATCH)
        const missing = batch.filter(r => !have.has(r.id)).map(r => r.id)
        if (missing.length) {
          const { data, error } = await sb.from('sessions').select('id, transcript').in('id', missing)
          if (gone) return
          if (error) { setState('failed'); return }
          for (const r of data ?? []) have.set(r.id, r.transcript)
        }
        for (const r of batch) {
          const transcript = have.get(r.id) ?? null
          const notes = parseNotes(r.summary)
          const sections = editOf.get(r.id) ?? (notes ? groundedNotes(notes, transcript) : [])
          done = [...done, prepare({
            id: r.id, title: r.name || r.subject || 'Lecture', module: r.name ? r.subject : null, startedAt: r.started_at,
            locked: Date.parse(r.started_at) < cutoff, notes: asPoints(sections), words: wordsOf.get(r.id) ?? [], transcript,
          })]
          // Let typing through: a long lecture takes a moment to get ready.
          await new Promise(res => setTimeout(res, 0))
          if (gone) return
        }
        setDocs(done)
      }
      setState('ready')
    })()
    return () => { gone = true }
  }, [wanted, attempt, version, historyDays, editsOn])

  const result = useMemo(() => searchLectures(docs, query), [docs, query])
  useEffect(() => { onActive(searching) }, [searching, onActive])

  // How it went, never what was asked.
  useEffect(() => {
    if (!result || state !== 'ready') return
    const t = setTimeout(() => capture('lectures_searched', { found: result.hits.length, locked: result.locked, respelled: result.respelled.length > 0, lectures: docs.length }), 1500)
    return () => clearTimeout(t)
  }, [result, state, docs.length])

  const change = (v: string) => { setText(v); setShown(SHOWN); if (v.trim()) setWanted(true) }
  const n = result?.hits.length ?? 0
  const status = !searching ? ''
    : state === 'failed' ? ''
    : !result && query.trim() ? 'Keep typing to search.'
    : state !== 'ready' ? `${n ? `${n} found so far. ` : ''}Looking through your lectures${total ? `, ${docs.length} of ${total}` : ''}…`
    : n ? `${n} ${n === 1 ? 'lecture' : 'lectures'}` : result?.locked ? 'Nothing in your recent lectures.' : 'Nothing found. Try fewer words, or another spelling.'
  const swaps = n ? result!.respelled : []

  return (
    <div className="ph-no-capture w-full max-w-3xl mx-auto px-4 sm:px-6 pt-4">
      <label htmlFor="lecture-search" className="block text-[13px] font-medium dark:text-white/75 text-gray-700 mb-1.5">Search your lectures</label>
      <div className="relative">
        <input
          id="lecture-search" type="text" role="searchbox" enterKeyHint="search" autoComplete="off" dir="auto" value={text} maxLength={200}
          onChange={e => change(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') change('') }}
          placeholder="Names, notes, words and transcripts" className={`${input} pr-20`}
        />
        {text && <button onClick={() => { change(''); document.getElementById('lecture-search')?.focus() }} className={`${link} absolute right-2 inset-y-0 min-w-[40px] px-2`}>Clear</button>}
      </div>

      {searching && (
        <div className="pb-6">
          <p aria-live="polite" className="min-h-[20px] mt-3 text-[13px] dark:text-white/65 text-gray-600">{status}</p>
          {swaps.map(r => (
            <p key={r.asked} className="mt-1 text-[13px] dark:text-white/65 text-gray-600" dir="auto">No lecture has &ldquo;{r.asked}&rdquo;. Showing {r.used.map(u => `“${u}”`).join(', ')}.</p>
          ))}
          {state === 'failed' && (
            <div role="alert" className="mt-1 flex flex-wrap items-center gap-3">
              <p className="text-[14px] dark:text-white/80 text-gray-800">{docs.length ? 'Some lectures could not be searched.' : 'Your lectures could not be searched just now.'}</p>
              <button onClick={() => setAttempt(a => a + 1)} className={quiet}>Try again</button>
            </div>
          )}
          <ul className="mt-3 space-y-3">
            {result?.hits.slice(0, shown).map(h => (
              <li key={h.id} className={`${card} overflow-hidden`}>
                <Link href={`/history/${h.id}`} className="block px-5 pt-4 pb-2 dark:hover:bg-white/[0.04] hover:bg-[#FBFAFD] transition-colors">
                  <span dir="auto" className="block text-[15px] font-semibold break-words"><Marked text={h.title} marks={h.titleMarks} /></span>
                  <span className="block text-[13px] dark:text-white/60 text-gray-600 mt-0.5">{day(h.startedAt)}{h.module ? ` · ${h.module}` : ''}</span>
                </Link>
                {h.lines.map((l, i) => (
                  <Link key={i} href={`/history/${h.id}${l.tab === 'notes' ? '' : `?tab=${l.tab}`}`} className="block px-5 py-2.5 dark:hover:bg-white/[0.04] hover:bg-[#FBFAFD] transition-colors">
                    <span className="block text-[12px] font-semibold dark:text-brand-300 text-brand-700">{TAB_NAMES[l.tab]}</span>
                    <span dir="auto" className="block text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/80 text-gray-800 break-words"><Marked text={l.text} marks={l.marks} /></span>
                  </Link>
                ))}
                <p className="px-5 pb-3 text-[12px] dark:text-white/55 text-gray-600">{h.more > 0 && `and ${h.more} more ${h.more === 1 ? 'place' : 'places'} in this lecture`}</p>
              </li>
            ))}
          </ul>
          {n > shown && <button onClick={() => setShown(s => s + SHOWN)} className={`${quiet} mt-4 w-full`}>Show more</button>}
          {!!result?.locked && (
            <p className="mt-4 text-[14px] leading-relaxed dark:text-white/70 text-gray-700">
              {result.locked} older {result.locked === 1 ? 'lecture also matches' : 'lectures also match'}. Free shows the last {historyDays} days, and Pro shows them all.{' '}
              <button onClick={() => setPaywall(true)} className={link}>See Pro</button>
            </p>
          )}
        </div>
      )}
      {paywall && <PaywallModal source="search_locked" onClose={() => setPaywall(false)} />}
    </div>
  )
}
