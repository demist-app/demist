'use client'

// "Worth another look": words that were hard in flashcards, questions
// answered wrong, and moments marked "I'm lost", in one list (switch:
// weak_spots). ph-no-capture: the list is all lecture content.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { capture, reportWriteFailure } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { useFeature } from '@/lib/useFeature'
import { readAll } from '@/lib/readAll'
import { inOrder, moments, weakItem, weakWords, RECENT_DAYS, type Mark, type Review, type Trouble } from '@/lib/weakSpots'
import { excerpt } from '@/components/LostMoments'
import { PaywallModal } from '@/components/PaywallModal'
import { card, day, link, Problem, quiet, Waiting } from '@/components/GroupUi'

type Kind = 'word' | 'question' | 'moment'
interface Spot extends Trouble {
  key: string; kind: Kind; heading: string; text: string | null; answer: string | null
  from: string | null; href: string | null
  done: (() => Promise<Db>) | null          // null: cannot be ticked off yet
  undo: (() => Promise<Db>) | null
}
type Db = { error: { code?: string; message?: string } | null }
interface Lecture { id: string; name: string | null; subject: string | null; started_at: string }

const KIND: Record<Kind, string> = { word: 'Word', question: 'From your notes', moment: 'A moment you marked' }
const REVIEW_DAYS = 180
const FIRST = 20
const clock = (ms: number) => { const m = Math.floor(ms / 60_000); return `${m} ${m === 1 ? 'minute' : 'minutes'} in` }
// Ids travel in the address of the request, so not all at once.
async function byIds<T>(ids: string[], size: number, page: (some: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[] | null> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += size) {
    const { data, error } = await page(ids.slice(i, i + size))
    if (error) return null
    out.push(...((data ?? []) as T[]))
  }
  return out
}

async function read(historyDays: number | null): Promise<{ spots: Spot[]; hidden: number } | null> {
  const sb = createClient()
  const { data: { session } } = await sb.auth.getSession()
  if (!session) return null
  const uid = session.user.id
  const since = new Date(Date.now() - REVIEW_DAYS * 86_400_000).toISOString()
  // understood_at is migration 050. Without it a moment has no "got this".
  const readMarks = async () => {
    const cols = 'id, session_id, at_ms, transcript_offset, created_at'
    const first = await sb.from('session_marks').select(cols).is('understood_at', null).order('id').limit(1000)
    if (first.error?.code !== '42703') return { rows: first.error ? null : first.data as Mark[], canClear: true }
    const plain = await sb.from('session_marks').select(cols).order('id').limit(1000)
    return { rows: plain.error ? null : plain.data as Mark[], canClear: false }
  }
  type Item = { id: string; kind: string; session_id: string | null; created_at: string; stats: { seen?: number; right?: number; last?: string }; body: { question?: string; right?: string; front?: string; back?: string } }
  const [reviews, items, marks] = await Promise.all([
    readAll<Review>((a, b) => sb.from('review_log').select('term_id, grade, reviewed_at').eq('user_id', uid).gte('reviewed_at', since).order('reviewed_at').order('id').range(a, b)),
    readAll<Item>((a, b) => sb.from('study_items').select('id, kind, session_id, created_at, stats, body').in('kind', ['question', 'card']).eq('stats->>last', 'wrong').order('id').range(a, b), 500),
    readMarks(),
  ])
  if (!reviews || !items || !marks.rows) return null
  const hard = weakWords(reviews), moment = moments(marks.rows)
  type Term = { id: string; term: string; definition: string; session_id: string | null; known: boolean | null; dismissed: boolean | null; sm2_interval: number; sm2_ease: number }
  const terms = await byIds<Term>([...hard.keys()], 80, some => sb.from('terms').select('id, term, definition, session_id, known, dismissed, sm2_interval, sm2_ease').in('id', some))
  if (!terms) return null
  const ids = [...new Set([...terms.map(t => t.session_id), ...items.map(i => i.session_id), ...moment.map(m => m.sessionId)].filter((x): x is string => !!x))]
  const lectures = await byIds<Lecture>(ids, 80, some => sb.from('sessions').select('id, name, subject, started_at').in('id', some))
  if (!lectures) return null
  const lectureOf = new Map(lectures.map(l => [l.id, l]))
  const cutoff = historyDays === null ? 0 : Date.now() - historyDays * 86_400_000
  const open = (id: string | null) => { const l = id ? lectureOf.get(id) : undefined; return !!l && Date.parse(l.started_at) >= cutoff }
  const from = (id: string | null) => { const l = id ? lectureOf.get(id) : undefined; return l ? `${l.name || l.subject || 'Lecture'}, ${day(l.started_at)}` : null }
  // Transcripts are long: only for open lectures with a marked moment.
  const said = await byIds<{ id: string; transcript: string | null }>([...new Set(moment.map(m => m.sessionId))].filter(open), 5, some => sb.from('sessions').select('id, transcript').in('id', some))
  if (!said) return null
  const transcriptOf = new Map(said.map(s => [s.id, s.transcript]))

  const spots: Spot[] = []
  let hidden = 0
  for (const t of terms) {
    if (t.known || t.dismissed) continue
    // Words are free for good, like the glossary; only the way to a closed
    // lecture is left out.
    let saved: string | null = null
    spots.push({
      ...hard.get(t.id)!, key: `w${t.id}`, kind: 'word', heading: t.term, text: t.definition, answer: null, from: from(t.session_id), href: open(t.session_id) ? `/history/${t.session_id}?tab=words` : null,
      done: async () => { const r = await sb.from('review_log').insert({ user_id: uid, term_id: t.id, grade: 3, interval_before: t.sm2_interval, ease_before: t.sm2_ease }).select('id').single(); saved = r.data?.id ?? null; return r },
      undo: async () => sb.from('review_log').delete().eq('id', saved!),
    })
  }
  for (const i of items) {
    const w = weakItem(i.stats, i.created_at), q = i.kind === 'card' ? i.body.front : i.body.question
    if (!w || !q) continue
    if (i.session_id && !open(i.session_id)) { hidden++; continue }
    const last = (v: string) => async () => sb.from('study_items').update({ stats: { ...i.stats, last: v } }).eq('id', i.id)
    spots.push({ ...w, key: `q${i.id}`, kind: 'question', heading: q, text: null, answer: (i.kind === 'card' ? i.body.back : i.body.right) ?? null, from: from(i.session_id), href: i.session_id ? `/history/${i.session_id}?tab=quiz` : null, done: last('right'), undo: last('wrong') })
  }
  for (const m of moment) {
    if (!open(m.sessionId)) { hidden++; continue }
    const set = (v: string | null) => async () => sb.from('session_marks').update({ understood_at: v }).in('id', m.ids)
    spots.push({
      ...m, key: `m${m.ids[0]}`, kind: 'moment', heading: clock(m.atMs), answer: null, from: from(m.sessionId), href: `/history/${m.sessionId}`,
      text: excerpt(transcriptOf.get(m.sessionId) ?? '', m.offset) ?? 'The transcript for this lecture was not saved, so only the time is shown.',
      done: marks.canClear ? () => set(new Date().toISOString())() : null, undo: marks.canClear ? set(null) : null,
    })
  }
  return { spots: inOrder(spots), hidden }
}

export default function AgainPage() {
  const on = useFeature('weak_spots'), lecturePage = useFeature('lecture_page')
  const { limits, loaded } = useEntitlements()
  const [data, setData] = useState<{ spots: Spot[]; hidden: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [shown, setShown] = useState(FIRST)
  const [gone, setGone] = useState<Set<string>>(new Set())
  const [last, setLast] = useState<Spot | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [paywall, setPaywall] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    const r = await read(limits.historyDays).catch(() => null)
    if (!r) { setFailed(true); return }
    setData(r); setGone(new Set())
    const n = (k: Kind) => r.spots.filter(s => s.kind === k).length
    capture('weak_spots_viewed', { words: n('word'), questions: n('question'), moments: n('moment'), hidden: r.hidden })
  }, [limits.historyDays])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (on && loaded) void load() }, [on, loaded, load])

  const change = async (s: Spot, back: boolean) => {
    if (busy) return
    setBusy(true); setMsg('')
    const { error } = await (back ? s.undo! : s.done!)()
    setBusy(false)
    if (reportWriteFailure(back ? 'weak_spots.undo' : 'weak_spots.done', error)) { setMsg('That was not saved. Try again.'); return }
    setGone(g => { const n = new Set(g); if (back) n.delete(s.key); else n.add(s.key); return n })
    setLast(back ? null : s)
    setMsg(back ? 'Back on the list.' : 'Taken off. It only comes back if it trips you up again.')
    if (!back) capture('weak_spot_done', { kind: s.kind })
  }

  const list = data?.spots.filter(s => !gone.has(s.key)) ?? []
  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 nav-bottom-pad">
      <div className="ph-no-capture w-full max-w-3xl mx-auto px-4 sm:px-6 py-6">
        <Link href="/study" className={link}>← Study</Link>
        <h1 className="text-[28px] font-bold tracking-tight leading-tight mt-3">Worth another look</h1>
        {!on ? null : failed ? <Problem retry={() => void load()}>Your list could not be loaded just now.</Problem> : !data ? <div className="mt-6"><Waiting /></div> : (
          <>
            {list.length > 0 && (
              <p className="text-[15px] leading-relaxed dark:text-white/70 text-gray-700 mt-1.5">
                Words, questions and moments that were hard the first time. The last {RECENT_DAYS / 7} weeks come first, starting with what came up most often.
              </p>
            )}
            <div className="min-h-[40px] mt-2 flex items-center gap-2">
              <p aria-live="polite" className="text-[14px] dark:text-brand-200 text-brand-800">{msg}</p>
              {last?.undo && gone.has(last.key) && <button disabled={busy} onClick={() => change(last, true)} className={`${link} min-h-[40px]`}>Undo</button>}
            </div>
            {list.length === 0 && (
              <div className={`${card} px-6 py-8`}>
                <p className="text-[16px] font-semibold mb-1.5">Nothing here right now</p>
                <p className="text-[15px] leading-relaxed dark:text-white/70 text-gray-700">
                  Words you find hard in flashcards, questions you miss and moments you mark with &ldquo;I&rsquo;m lost&rdquo; collect here, so you do not have to remember them.
                </p>
              </div>
            )}
            <ul className="space-y-3">
              {list.slice(0, shown).map(s => (
                <li key={s.key} className={`${card} px-5 py-4`}>
                  <p className="text-[12px] font-semibold dark:text-brand-300 text-brand-700">{KIND[s.kind]}</p>
                  <h2 dir="auto" className="text-[calc(1rem*var(--df-scale))] font-semibold leading-snug mt-0.5 break-words">{s.heading}</h2>
                  {s.text && <p dir="auto" className="text-[calc(0.9375rem*var(--df-scale))] leading-relaxed dark:text-white/80 text-gray-800 mt-1.5 break-words">{s.text}</p>}
                  {s.answer && (
                    <details className="mt-1">
                      <summary className={`${link} cursor-pointer w-fit py-2.5`}>Show the answer</summary>
                      <p dir="auto" className="text-[calc(0.9375rem*var(--df-scale))] leading-relaxed dark:text-white/80 text-gray-800 break-words">{s.answer}</p>
                    </details>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mt-3">
                    <span className="min-w-0 text-[13px] dark:text-white/60 text-gray-600 break-words">
                      {s.href && lecturePage ? <Link href={s.href} className={`${link} -ml-1 inline-block py-2.5`}>{s.from}</Link> : s.from}
                    </span>
                    {s.done && <button disabled={busy} onClick={() => change(s, false)} className={quiet} aria-label={`I've got this now: ${s.heading}`}>I&rsquo;ve got this now</button>}
                  </div>
                </li>
              ))}
            </ul>
            {list.length > shown && <button onClick={() => setShown(n => n + FIRST)} className={`${quiet} mt-4 w-full`}>Show more</button>}
            {data.hidden > 0 && (
              <p className="text-[14px] leading-relaxed dark:text-white/70 text-gray-700 mt-5">
                {data.hidden} more {data.hidden === 1 ? 'is' : 'are'} from lectures older than {limits.historyDays} days. Nothing has been deleted, and Pro shows them.{' '}
                <button onClick={() => setPaywall(true)} className={link}>See Pro</button>
              </p>
            )}
          </>
        )}
      </div>
      {paywall && <PaywallModal source="weak_spots_locked" onClose={() => setPaywall(false)} />}
    </main>
  )
}
