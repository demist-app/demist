// "Worth another look": words that were hard in flashcards, questions answered
// wrong and moments marked "I'm lost", in one list. As
// web/app/(app)/study/again/page.tsx; what counts is shared (weakSpots.ts).
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { router, type Href } from 'expo-router'
import { supabase as sb } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { capture, reportWriteFailure } from '../lib/analytics'
import { day, excerpt } from '../lib/format'
import { seePro } from '../lib/studyTools'
import { readAll } from '../lib/shared/readAll'
import { inOrder, moments, RECENT_DAYS, weakItem, weakWords, type Mark, type Review, type Trouble } from '../lib/shared/weakSpots'
import { Button, Card, haptic, ModalBar, Screen, T, Title } from '../components/ui'
import { Link, Problem, Waiting } from '../components/bits'

type Kind = 'word' | 'question' | 'moment'
type Db = { error: { code?: string; message: string } | null }
interface Spot extends Trouble {
  key: string; kind: Kind; heading: string; text: string | null; answer: string | null
  from: string | null; href: Href | null
  done: () => Promise<Db>; undo: () => Promise<Db>
}
interface Lecture { id: string; name: string | null; subject: string | null; started_at: string }

const KIND: Record<Kind, string> = { word: 'Word', question: 'From your notes', moment: 'A moment you marked' }
const REVIEW_DAYS = 180
const FIRST = 20
const minutesIn = (ms: number) => { const m = Math.floor(ms / 60_000); return `${m} ${m === 1 ? 'minute' : 'minutes'} in` }
// Ids travel in the address of the request, so not all at once.
async function byIds<R>(ids: string[], size: number, page: (some: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<R[] | null> {
  const out: R[] = []
  for (let i = 0; i < ids.length; i += size) {
    const { data, error } = await page(ids.slice(i, i + size))
    if (error) return null
    out.push(...((data ?? []) as R[]))
  }
  return out
}

async function read(uid: string, historyDays: number | null): Promise<{ spots: Spot[]; hidden: number } | null> {
  const since = new Date(Date.now() - REVIEW_DAYS * 86_400_000).toISOString()
  type Item = { id: string; kind: string; session_id: string | null; created_at: string; stats: { seen?: number; right?: number; last?: string }; body: { question?: string; right?: string; front?: string; back?: string } }
  const [reviews, items, marks] = await Promise.all([
    readAll<Review>((a, b) => sb.from('review_log').select('term_id, grade, reviewed_at').eq('user_id', uid).gte('reviewed_at', since).order('reviewed_at').order('id').range(a, b)),
    readAll<Item>((a, b) => sb.from('study_items').select('id, kind, session_id, created_at, stats, body').in('kind', ['question', 'card']).eq('stats->>last', 'wrong').order('id').range(a, b), 500),
    sb.from('session_marks').select('id, session_id, at_ms, transcript_offset, created_at').is('understood_at', null).order('id').limit(1000),
  ])
  if (!reviews || !items || marks.error) return null
  const hard = weakWords(reviews), moment = moments(marks.data as Mark[])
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
  const to = (id: string, tab?: string): Href => ({ pathname: '/session/[id]', params: tab ? { id, tab } : { id } })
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
      ...hard.get(t.id)!, key: `w${t.id}`, kind: 'word', heading: t.term, text: t.definition, answer: null, from: from(t.session_id), href: open(t.session_id) ? to(t.session_id!, 'words') : null,
      done: async () => { const r = await sb.from('review_log').insert({ user_id: uid, term_id: t.id, grade: 3, interval_before: t.sm2_interval, ease_before: t.sm2_ease }).select('id').single(); saved = r.data?.id ?? null; return r },
      undo: async () => sb.from('review_log').delete().eq('id', saved!),
    })
  }
  for (const i of items) {
    const w = weakItem(i.stats, i.created_at), q = i.kind === 'card' ? i.body.front : i.body.question
    if (!w || !q) continue
    if (i.session_id && !open(i.session_id)) { hidden++; continue }
    const last = (v: string) => async () => sb.from('study_items').update({ stats: { ...i.stats, last: v } }).eq('id', i.id)
    spots.push({ ...w, key: `q${i.id}`, kind: 'question', heading: q, text: null, answer: (i.kind === 'card' ? i.body.back : i.body.right) ?? null, from: from(i.session_id), href: i.session_id ? to(i.session_id, 'quiz') : null, done: last('right'), undo: last('wrong') })
  }
  for (const m of moment) {
    if (!open(m.sessionId)) { hidden++; continue }
    const set = async (v: string | null) => sb.from('session_marks').update({ understood_at: v }).in('id', m.ids)
    spots.push({
      ...m, key: `m${m.ids[0]}`, kind: 'moment', heading: minutesIn(m.atMs), answer: null, from: from(m.sessionId), href: to(m.sessionId),
      text: excerpt(transcriptOf.get(m.sessionId) ?? '', m.offset) ?? 'The transcript for this lecture was not saved, so only the time is shown.',
      done: () => set(new Date().toISOString()), undo: () => set(null),
    })
  }
  return { spots: inOrder(spots), hidden }
}

export default function Again() {
  const { session, limits, profileLoaded } = useAccount()
  const uid = session?.user.id
  const [data, setData] = useState<{ spots: Spot[]; hidden: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [shown, setShown] = useState(FIRST)
  const [gone, setGone] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [last, setLast] = useState<Spot | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    if (!uid) return
    setFailed(false)
    const r = await read(uid, limits.historyDays).catch(() => null)
    if (!r) { setFailed(true); return }
    setData(r); setGone(new Set())
    const n = (k: Kind) => r.spots.filter(s => s.kind === k).length
    capture('weak_spots_viewed', { words: n('word'), questions: n('question'), moments: n('moment'), hidden: r.hidden, platform: 'ios' })
  }, [uid, limits.historyDays])
  useEffect(() => { if (profileLoaded) void load() }, [profileLoaded, load])

  const change = async (s: Spot, back: boolean) => {
    if (busy) return
    setBusy(true); setMsg('')
    const { error } = await (back ? s.undo() : s.done()).catch(() => ({ error: { message: 'request failed' } }))
    setBusy(false)
    if (error) { reportWriteFailure(back ? 'weak_spots.undo' : 'weak_spots.done', error); setMsg('That was not saved. Try again.'); return }
    if (!back) haptic.success()
    setGone(g => { const n = new Set(g); if (back) n.delete(s.key); else n.add(s.key); return n })
    setLast(back ? null : s)
    setMsg(back ? 'Back on the list.' : 'Taken off. It only comes back if it trips you up again.')
    if (!back) capture('weak_spot_done', { kind: s.kind, platform: 'ios' })
  }

  const list = data?.spots.filter(s => !gone.has(s.key)) ?? []
  return (
    <Screen>
      <ModalBar label="Done" />
      <Title sub={list.length ? `Words, questions and moments that were hard the first time. The last ${RECENT_DAYS / 7} weeks come first, starting with what came up most often.` : undefined}>Worth another look</Title>
      {failed ? <Problem text="Your list could not be loaded just now." retry={() => void load()} /> : !data ? <Waiting /> : (
        <View style={{ gap: 12 }}>
          {msg ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <T size={14} tone="muted">{msg}</T>
              {last && gone.has(last.key) ? <Link label="Undo" disabled={busy} onPress={() => void change(last, true)} /> : null}
            </View>
          ) : null}
          {!list.length ? (
            <Card>
              <T size={16} weight={700}>Nothing here right now</T>
              <T tone="muted" style={{ marginTop: 4 }}>Words you find hard in flashcards, questions you miss and moments you mark with “I’m lost” collect here, so you do not have to remember them.</T>
            </Card>
          ) : null}
          {list.slice(0, shown).map(s => (
            <Card key={s.key}>
              <T size={12} weight={600} tone="accent">{KIND[s.kind]}</T>
              <T size={17} weight={700} accessibilityRole="header" style={{ marginTop: 2 }}>{s.heading}</T>
              {s.text ? <T style={{ marginTop: 6 }}>{s.text}</T> : null}
              {s.answer ? (
                <>
                  <Link label={open.has(s.key) ? 'Hide the answer' : 'Show the answer'} onPress={() => setOpen(o => { const n = new Set(o); if (!n.delete(s.key)) n.add(s.key); return n })} />
                  {open.has(s.key) ? <T>{s.answer}</T> : null}
                </>
              ) : null}
              {s.from ? (s.href ? <Link label={s.from} accessibilityLabel={`Open ${s.from}`} onPress={() => router.push(s.href!)} /> : <T size={13} tone="muted" style={{ marginVertical: 10 }}>{s.from}</T>) : null}
              <Button kind="secondary" label="I’ve got this now" accessibilityHint={s.heading} disabled={busy} onPress={() => void change(s, false)} style={{ minHeight: 44, borderWidth: 1, alignSelf: 'flex-start' }} />
            </Card>
          ))}
          {list.length > shown ? <Button kind="secondary" label="Show more" onPress={() => setShown(n => n + FIRST)} /> : null}
          {data.hidden > 0 ? (
            <View>
              <T size={14} tone="muted">{data.hidden} more {data.hidden === 1 ? 'is' : 'are'} from lectures older than {limits.historyDays} days. Nothing has been deleted, and Pro shows them.</T>
              <Link label="See Pro" onPress={() => seePro('weak_spots_locked')} />
            </View>
          ) : null}
        </View>
      )}
    </Screen>
  )
}
