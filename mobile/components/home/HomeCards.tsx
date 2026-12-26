// Reasons to come back, under the record button: the next class, dates a
// lecturer gave, the lecture to pick up, and a two-minute recap before a
// class. Never more than two at once. As web/components/home/HomeCards.tsx;
// the choosing is shared (lib/shared/homeCards.ts), and nothing is sent.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { supabase as sb } from '../../lib/supabase'
import { useAccount } from '../../lib/account'
import { usePrefs } from '../../lib/prefs'
import { capture } from '../../lib/analytics'
import { day } from '../../lib/format'
import { classToApply, endOf, moduleName, sameModule, type ClassEntry } from '../../lib/shared/classNow'
import { clock } from '../../lib/shared/timetable'
import { daysTo, inOrder, localDate, suggestionsFrom, type Deadline } from '../../lib/shared/deadlines'
import { chooseCards, nextClass, pickUp, recapLecture, recapOf, usualClass, RECAP_AHEAD, type HomeCard, type HomeLecture, type PastLecture } from '../../lib/shared/homeCards'
import type { NotesSection } from '../../lib/shared/lectureNotes'
import { loadClasses, loadDeadlines, openedLectures, putAway, putAwayCards } from '../../lib/studyPlan'
import { Button, Card, ListGroup, ListRow, T } from '../ui'
import { Link, Sheet } from '../bits'
import { DatesCard, useChanges } from './Dates'

const DAY = 86_400_000
interface LectureRow extends PastLecture { summary: string | null }
interface Recap { lecture: PastLecture; sections: NotesSection[]; words: { term: string; definition: string }[] }

// Transcripts are large and a finished one does not change, so each is read
// once while the app runs.
const transcripts = new Map<string, string>()
// The timetable suggests a module once per class. After that it is the student's.
const applied = new Set<string>()

/** busy: a recording may be starting, or the module is being typed. */
export function HomeCards({ busy, subject, setSubject }: { busy: boolean; subject: string; setSubject: (s: string) => void }) {
  const { limits, profileLoaded } = useAccount()
  const historyDays = limits.historyDays
  const [now, setNow] = useState(() => Date.now())
  const [classes, setClassList] = useState<ClassEntry[] | null>(null)
  const [dates, setDates] = useState<Deadline[] | null>(null)
  const [lectures, setLectures] = useState<(HomeLecture & { transcript: string | null })[]>([])
  const [past, setPast] = useState<PastLecture[] | null>(null)
  const [recap, setRecap] = useState<Recap | null>(null)
  const [failed, setFailed] = useState(false)
  const [kept, setKept] = useState<{ opened: Set<string>; away: Set<string> } | null>(null)
  const [reading, setReading] = useState(false)
  const { change, status } = useChanges(setDates)

  const load = useCallback(async () => {
    const t = Date.now()
    let ok = true
    const readLectures = async () => {
      // Inside the plan's history window, like everything else that shows a lecture.
      const since = new Date(t - Math.min(14, historyDays ?? 14) * DAY).toISOString()
      const { data, error } = await sb.from('sessions').select('id, name, subject, started_at, ended_at, summary').gte('started_at', since).order('started_at', { ascending: false }).limit(15)
      if (error) { ok = false; return }
      const rows = (data ?? []) as LectureRow[], ids = rows.map(r => r.id)
      const missing = rows.filter(r => r.ended_at && !transcripts.has(r.id)).map(r => r.id)
      const [tx, words] = await Promise.all([
        missing.length ? sb.from('sessions').select('id, transcript').in('id', missing) : null,
        ids.length ? sb.from('terms').select('session_id').in('session_id', ids).eq('known', false).eq('sm2_review_count', 0).limit(1000) : null,
      ])
      if (tx?.error || words?.error) ok = false
      for (const r of (tx?.data ?? []) as { id: string; transcript: string | null }[]) if (r.transcript) transcripts.set(r.id, r.transcript)
      const count = new Map<string, number>()
      for (const w of (words?.data ?? []) as { session_id: string }[]) count.set(w.session_id, (count.get(w.session_id) ?? 0) + 1)
      setLectures(rows.map(r => ({ id: r.id, name: r.name, subject: r.subject, started_at: r.started_at, ended_at: r.ended_at, hasNotes: !!r.summary, chars: transcripts.get(r.id)?.length ?? 0, newWords: count.get(r.id) ?? 0, transcript: transcripts.get(r.id) ?? null })))
    }
    await Promise.all([
      loadClasses().then(c => { if (c) setClassList(c); else ok = false }),
      loadDeadlines().then(d => { if (d) setDates(d); else ok = false }),
      readLectures(),
      // Times and modules only, to find last week's lecture and the usual hour.
      sb.from('sessions').select('id, name, subject, started_at, ended_at').gte('started_at', new Date(t - 42 * DAY).toISOString()).order('started_at', { ascending: false }).limit(200)
        .then(({ data, error }) => { if (error) ok = false; else setPast((data ?? []) as PastLecture[]) }),
      Promise.all([openedLectures(), putAwayCards()]).then(([opened, away]) => setKept({ opened, away })),
    ])
    setFailed(!ok); setNow(Date.now())
  }, [historyDays])
  useFocusEffect(useCallback(() => { if (profileLoaded) void load() }, [profileLoaded, load]))
  // The screen is often left open all morning; the next class has to keep up.
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(id) }, [])

  // The module, in time for the class. Shown on screen before anything is
  // recorded, so the student sees it and can change it, and so the permission
  // question that follows asks about the right module. In the student's own
  // spelling when they have one, because permission is kept by name.
  //
  // Hands off for a while after a recording may have been starting or the
  // module was being typed: changing it then could lose the transcript.
  const busyAt = useRef(0)
  useEffect(() => {
    if (busy) { busyAt.current = Date.now(); return }
    if (!classes || !past || Date.now() - busyAt.current < 15 * 60_000) return
    const c = classToApply(now)
    if (!c || applied.has(c.id)) return
    applied.add(c.id)
    const mod = moduleName(c)
    const own = [subject, ...past.map(p => p.subject)].find(x => sameModule(x, mod)) ?? mod
    if (own !== subject) { setSubject(own); capture('timetable_module_set', { platform: 'ios' }) }
  }, [classes, past, now, busy, subject, setSubject])

  const today = localDate(new Date(now))
  const next = classes ? nextClass(classes, now) : null
  const opening = next ? Date.parse(next.starts_at) - now : null
  const openDates = useMemo(() => inOrder(dates ?? []), [dates])
  const suggestion = useMemo(() => (dates ? suggestionsFrom(lectures, dates, today)[0] ?? null : null), [dates, lectures, today])
  const left = kept ? pickUp(lectures, { now, opened: kept.opened, dismissed: kept.away, wordsShownElsewhere: false }) : null

  // The recap: which lecture, then what is in it.
  const usual = past && classes && !classes.length ? usualClass(past, now) : null
  const recapModule = next && opening! > 0 && opening! <= RECAP_AHEAD ? moduleName(next) : usual?.module ?? null
  const before = recapModule && past ? recapLecture(past, recapModule, now, historyDays) : null
  const beforeId = before && kept && !kept.away.has(`recap:${before.id}`) ? before.id : null
  useEffect(() => {
    if (!beforeId) return
    let gone = false
    void Promise.all([
      sb.from('sessions').select('id, name, subject, started_at, ended_at, summary, transcript').eq('id', beforeId).maybeSingle(),
      sb.from('note_edits').select('doc').eq('session_id', beforeId).maybeSingle(),
      sb.from('terms').select('term, definition').eq('session_id', beforeId).eq('known', false).order('sm2_review_count').order('created_at').limit(5),
    ]).then(([s, e, w]) => {
      // A recap that cannot be read is not worth an error: the class card takes its place.
      if (gone || s.error || e.error || !s.data) return
      const row = s.data as LectureRow & { transcript: string | null }
      const sections = recapOf(e.data?.doc ?? null, row.summary, row.transcript), words = (w.data ?? []) as Recap['words']
      if (sections.length || words.length) setRecap({ lecture: row, sections, words })
    })
    return () => { gone = true }
  }, [beforeId])
  const showRecap = !!recap && recap.lecture.id === beforeId

  const shown = chooseCards({ classIn: opening, recap: showRecap, dueIn: daysTo(openDates[0]?.due_on ?? null, today) ?? (openDates.length ? 999 : null), suggestion: !!suggestion, pickUp: !!left })
  const key = shown.join(',')
  useEffect(() => { if (key) capture('home_cards_shown', { cards: key, platform: 'ios' }) }, [key])

  const dismiss = (what: string, kind: HomeCard) => {
    void putAway(what)
    setKept(k => k && { ...k, away: new Set([...k.away, what]) })
    capture('home_card_put_away', { card: kind, platform: 'ios' })
  }
  const startsAt = next && opening! > 0 && opening! <= RECAP_AHEAD ? clock(next.starts_at) : usual ? clock(new Date(usual.startsAt).toISOString()) : ''
  const two = (main: string, go: () => void, away: () => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 }}>
      <Button kind="secondary" label={main} onPress={go} style={{ minHeight: 44, borderWidth: 1 }} />
      <Link label="Not now" onPress={away} />
    </View>
  )

  const cards: Record<HomeCard, () => React.ReactNode> = {
    recap: () => (
      <Card key="recap">
        <T size={16} weight={700} accessibilityRole="header">{next && recapModule === moduleName(next) ? `${recapModule} starts at ${startsAt}${next.location ? `, ${next.location}` : ''}` : `You usually have ${recapModule} at about ${startsAt}`}</T>
        <T size={14} tone="muted" style={{ marginTop: 2 }}>Two minutes on last time, {day(recap!.lecture.started_at)}.</T>
        {two('Read the recap', () => { setReading(true); capture('recap_opened', { sections: recap!.sections.length, words: recap!.words.length, from: next ? 'timetable' : 'habit', platform: 'ios' }) }, () => dismiss(`recap:${recap!.lecture.id}`, 'recap'))}
      </Card>
    ),
    class: () => {
      const on = opening! <= 0
      const when = on ? `On now, until ${clock(new Date(endOf(next!)).toISOString())}` : `${localDate(new Date(next!.starts_at)) === today ? 'Today' : 'Tomorrow'}, ${clock(next!.starts_at)}`
      return (
        <Card key="class">
          <T size={16} weight={700} accessibilityRole="header">{on ? next!.title : `Next: ${next!.title}`}</T>
          <T size={14} tone="muted" style={{ marginTop: 2 }}>{when}{next!.location ? `, ${next!.location}` : ''}</T>
        </Card>
      )
    },
    dates: () => <DatesCard key="dates" today={today} open={openDates} suggestion={suggestion} setDates={setDates} change={change} onAll={() => router.push('/dates')} />,
    pick_up: () => {
      const l = left!.lecture, words = left!.reason === 'words'
      const why = left!.reason === 'notes' ? 'Its notes have not been made yet.' : words ? `${l.newWords} ${l.newWords === 1 ? 'word' : 'words'} to look over.` : 'Read it through while you still remember it.'
      return (
        <Card key="pick_up">
          <T size={16} weight={700} accessibilityRole="header">Pick up where you left off</T>
          <T size={14} tone="muted" style={{ marginTop: 2 }}>{l.name || l.subject || 'Lecture'}, {day(l.started_at)}. {why}</T>
          {two('Open the lecture', () => { capture('pick_up_opened', { reason: left!.reason, platform: 'ios' }); router.push({ pathname: '/session/[id]', params: { id: l.id, ...(words ? { tab: 'words' } : {}) } }) }, () => dismiss(`pick:${l.id}`, 'pick_up'))}
        </Card>
      )
    },
  }

  return (
    <View style={{ marginTop: 20, gap: 12 }}>
      {shown.map(k => cards[k]())}
      {status}
      {failed ? <View style={{ marginHorizontal: 4 }}><T size={14} tone="muted">Some of your dates and classes could not be loaded.</T><Link label="Try again" onPress={() => void load()} /></View> : null}
      {dates || classes ? (
        <ListGroup>
          <ListRow title="Dates" detail={dates ? (openDates.length ? String(openDates.length) : 'Add one') : undefined} onPress={() => router.push('/dates')} />
          <ListRow title="Timetable" detail={classes && !classes.length ? 'Add yours' : undefined} onPress={() => router.push('/timetable')} />
        </ListGroup>
      ) : null}
      {reading && recap ? <RecapSheet {...recap} onClose={() => setReading(false)} /> : null}
    </View>
  )
}

function RecapSheet({ lecture, sections, words, onClose }: Recap & { onClose: () => void }) {
  const { c } = usePrefs()
  const [shown, setShown] = useState<Set<number>>(new Set())
  const flip = (i: number) => setShown(prev => { const n = new Set(prev); if (!n.delete(i)) n.add(i); return n })
  return (
    <Sheet title={`Last time: ${lecture.name || lecture.subject || 'your lecture'}`} onClose={onClose}>
      <T size={14} tone="muted">{day(lecture.started_at)}</T>
      {sections.map((s, i) => (
        <View key={i} style={{ marginTop: 6 }}>
          {s.heading ? <T size={17} weight={700}>{s.heading}</T> : null}
          <T size={17} style={{ marginTop: 2 }}>{s.points[0]}</T>
        </View>
      ))}
      {words.length > 0 ? (
        <View style={{ marginTop: 14 }}>
          <T size={13} weight={600} tone="muted" style={{ marginBottom: 8 }}>Do you remember these?</T>
          <ListGroup>
            {words.map((w, i) => (
              <Pressable key={i} onPress={() => flip(i)} accessibilityRole="button" accessibilityState={{ expanded: shown.has(i) }} style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                  <T size={16} weight={600} style={{ flex: 1 }}>{w.term}</T>
                  <T size={14} weight={600} tone="accent">{shown.has(i) ? 'Hide' : 'Show'}</T>
                </View>
                {shown.has(i) ? <T tone="muted">{w.definition}</T> : null}
              </Pressable>
            ))}
          </ListGroup>
        </View>
      ) : null}
      <T size={13} tone="muted" style={{ marginTop: 10, color: c.fgMuted }}>Taken from your notes, which are made automatically unless you have changed them. Check anything important.</T>
      <Button kind="secondary" label="Open the whole lecture" onPress={() => { onClose(); router.push({ pathname: '/session/[id]', params: { id: lecture.id } }) }} />
    </Sheet>
  )
}
