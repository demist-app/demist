'use client'

// Reasons to come back, on Home: the next class, dates a lecturer gave, the
// lecture to pick up, and a two-minute recap before a class. Never more than
// two at once (chooseCards in lib/homeCards.ts).
//
// Nothing here needs a model, so it is the same in the Windows app: sentences
// are found and dates guessed on the student's computer.
//
// With every switch off this renders nothing and asks the server for nothing.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { useFeature } from '@/lib/useFeature'
import { useRecordingSession } from '@/lib/recordingSession'
import { classToApply, endOf, moduleName, sameModule, type ClassEntry } from '@/lib/classNow'
import { clock } from '@/lib/timetable'
import { daysTo, inOrder, localDate, suggestionsFrom, type Deadline, type SaidIn } from '@/lib/deadlines'
import { chooseCards, nextClass, pickUp, recapLecture, recapOf, usualClass, RECAP_AHEAD, type HomeCard, type HomeLecture, type PastLecture } from '@/lib/homeCards'
import type { NotesSection } from '@/lib/lectureNotes'
import { loadClasses, loadDeadlines, markOpened, openedLectures, putAway, putAwayCards } from '@/lib/studyPlan'
import { card, day, link, quiet } from '@/components/GroupUi'
import { DatesCard, DatesSheet, useChanges } from '@/components/home/Dates'
import { RecapSheet } from '@/components/home/RecapSheet'

const DAY = 86_400_000
interface LectureRow extends PastLecture { summary: string | null }
interface Recap { lecture: PastLecture; sections: NotesSection[]; words: { term: string; definition: string }[] }

// Transcripts are large and a finished one does not change, so each is read
// once per visit to the app, not once per visit to Home.
const transcripts = new Map<string, string>()
// The timetable suggests a module once per class. After that it is the student's.
const applied = new Set<string>()

export function HomeCards({ busy }: { busy: boolean }) {
  const deadlines = useFeature('deadlines'), timetable = useFeature('timetable'), picking = useFeature('pick_up')
  if (!deadlines && !timetable && !picking) return null
  return <Cards busy={busy} deadlines={deadlines} timetable={timetable} picking={picking} />
}

function Cards({ busy, deadlines, timetable, picking }: { busy: boolean; deadlines: boolean; timetable: boolean; picking: boolean }) {
  const lecturePage = useFeature('lecture_page')
  const { limits, loaded } = useEntitlements()
  const { sessionSubject, setSessionSubject, sessionSubjectRef, recentSubjects, stats } = useRecordingSession()
  const historyDays = limits.historyDays
  const wordsElsewhere = stats.dueFlashcards > 0

  const [now, setNow] = useState(() => Date.now())
  const [classes, setClassList] = useState<ClassEntry[] | null>(null)
  const [dates, setDates] = useState<Deadline[] | null>(null)
  const [lectures, setLectures] = useState<(HomeLecture & { transcript: string | null })[]>([])
  const [past, setPast] = useState<PastLecture[]>([])
  const [recap, setRecap] = useState<Recap | null>(null)
  const [failed, setFailed] = useState(false)
  const [away, setAway] = useState<Set<string>>(() => putAwayCards())
  const [open, setOpen] = useState<'dates' | 'recap' | null>(null)
  const { change, status } = useChanges(setDates)

  const load = useCallback(async () => {
    const sb = createClient(), t = Date.now()
    let ok = true
    const readLectures = async () => {
      // Inside the plan's history window, like everything else that shows a lecture.
      const since = new Date(t - Math.min(14, historyDays ?? 14) * DAY).toISOString()
      const { data, error } = await sb.from('sessions').select('id, name, subject, started_at, ended_at, summary').gte('started_at', since).order('started_at', { ascending: false }).limit(15)
      if (error) { ok = false; return }
      const rows = (data ?? []) as LectureRow[]
      const missing = rows.filter(r => r.ended_at && !transcripts.has(r.id)).map(r => r.id)
      const ids = rows.map(r => r.id)
      const [tx, words] = await Promise.all([
        missing.length ? sb.from('sessions').select('id, transcript').in('id', missing) : null,
        picking && !wordsElsewhere && ids.length ? sb.from('terms').select('session_id').in('session_id', ids).eq('known', false).eq('sm2_review_count', 0).limit(1000) : null,
      ])
      if (tx?.error || words?.error) ok = false
      for (const r of (tx?.data ?? []) as { id: string; transcript: string | null }[]) if (r.transcript) transcripts.set(r.id, r.transcript)
      const count = new Map<string, number>()
      for (const w of (words?.data ?? []) as { session_id: string }[]) count.set(w.session_id, (count.get(w.session_id) ?? 0) + 1)
      setLectures(rows.map(r => ({ id: r.id, name: r.name, subject: r.subject, started_at: r.started_at, ended_at: r.ended_at, hasNotes: !!r.summary, chars: transcripts.get(r.id)?.length ?? 0, newWords: count.get(r.id) ?? 0, transcript: transcripts.get(r.id) ?? null })))
    }
    await Promise.all([
      timetable ? loadClasses().then(c => { if (c) setClassList(c); else ok = false }) : null,
      deadlines ? loadDeadlines().then(d => { if (d) setDates(d); else ok = false }) : null,
      deadlines || picking ? readLectures() : null,
      // Times and modules only, to find last week's lecture and the usual hour.
      picking ? sb.from('sessions').select('id, name, subject, started_at, ended_at').gte('started_at', new Date(t - 42 * DAY).toISOString()).order('started_at', { ascending: false }).limit(200)
        .then(({ data, error }) => { if (error) ok = false; else setPast((data ?? []) as PastLecture[]) }) : null,
    ])
    setFailed(!ok); setNow(Date.now())
  }, [deadlines, timetable, picking, historyDays, wordsElsewhere])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (loaded) void load() }, [loaded, load])
  // Home is often left open all morning; the next class has to keep up.
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(id) }, [])

  // "Ready for Memory", in time for the class. Shown on screen before anything
  // is recorded, so the student sees it and can change it, and so the
  // permission question that follows asks about the right module. In the
  // student's own spelling when they have one, because permission is kept by name.
  //
  // Hands off for a while after the module editor or the microphone check has
  // been open: a recording may be starting, with permission just confirmed for
  // the module on screen, and changing it then would lose the transcript.
  const busyAt = useRef(0)
  useEffect(() => {
    if (busy) { busyAt.current = Date.now(); return }
    if (!timetable || !classes || Date.now() - busyAt.current < 15 * 60_000) return
    const c = classToApply(now)
    if (!c || applied.has(c.id)) return
    applied.add(c.id)
    const mod = moduleName(c)
    const own = [sessionSubject, ...recentSubjects].find(s => sameModule(s, mod)) ?? mod
    if (own !== sessionSubject) { sessionSubjectRef.current = own; setSessionSubject(own); capture('timetable_module_set', {}) }
  }, [timetable, classes, now, busy, sessionSubject, recentSubjects, sessionSubjectRef, setSessionSubject])

  const today = localDate(new Date(now))
  const next = classes ? nextClass(classes, now) : null
  const opening = next ? Date.parse(next.starts_at) - now : null
  const openDates = useMemo(() => inOrder(dates ?? []), [dates])
  const suggestion = useMemo(
    () => (deadlines && dates ? suggestionsFrom(lectures as SaidIn[], dates, today)[0] ?? null : null),
    [deadlines, dates, lectures, today])
  const left = picking ? pickUp(lectures, { now, opened: openedLectures(), dismissed: away, wordsShownElsewhere: wordsElsewhere }) : null

  // ── The recap: which lecture, then what is in it ──
  const usual = picking && !classes?.length ? usualClass(past, now) : null
  const recapModule = !picking ? null : next && opening! > 0 && opening! <= RECAP_AHEAD ? moduleName(next) : usual?.module ?? null
  const before = recapModule ? recapLecture(past, recapModule, now, historyDays) : null
  const beforeId = before && !away.has(`recap:${before.id}`) ? before.id : null
  useEffect(() => {
    if (!beforeId || !loaded) return
    let gone = false
    const sb = createClient()
    void Promise.all([
      sb.from('sessions').select('id, name, subject, started_at, ended_at, summary, transcript').eq('id', beforeId).maybeSingle(),
      sb.from('note_edits').select('doc').eq('session_id', beforeId).maybeSingle(),
      sb.from('terms').select('term, definition').eq('session_id', beforeId).eq('known', false).order('sm2_review_count').order('created_at').limit(5),
    ]).then(([s, e, w]) => {
      // A recap that cannot be read is not worth an error on Home: the class
      // card takes its place.
      if (gone || s.error || e.error || !s.data) return
      const row = s.data as LectureRow & { transcript: string | null }
      const sections = recapOf(e.data?.doc ?? null, row.summary, row.transcript)
      const words = (w.data ?? []) as Recap['words']
      if (sections.length || words.length) setRecap({ lecture: row, sections, words })
    })
    return () => { gone = true }
  }, [beforeId, loaded])
  const showRecap = !!recap && recap.lecture.id === beforeId

  const shown = chooseCards({ classIn: opening, recap: showRecap, dueIn: daysTo(openDates[0]?.due_on ?? null, today) ?? (openDates.length ? 999 : null), suggestion: !!suggestion, pickUp: !!left })
  const key = shown.join(',')
  useEffect(() => { if (key) capture('home_cards_shown', { cards: key }) }, [key])

  if (!loaded) return null

  const dismiss = (what: string, kind: HomeCard) => { putAway(what); setAway(new Set([...away, what])); capture('home_card_put_away', { card: kind }) }
  const startsAt = next && opening! > 0 && opening! <= RECAP_AHEAD ? clock(next.starts_at) : usual ? clock(new Date(usual.startsAt).toISOString()) : ''
  const box = `${card} px-4 py-3.5`
  const small = 'text-[13px] dark:text-white/65 text-gray-600 mt-0.5 leading-relaxed'

  const cards: Record<HomeCard, () => React.ReactNode> = {
    recap: () => (
      <section key="recap" className={box}>
        <h2 className="text-[15px] font-semibold break-words">{next && recapModule === moduleName(next) ? `${recapModule} starts at ${startsAt}${next.location ? `, ${next.location}` : ''}` : `You usually have ${recapModule} at about ${startsAt}`}</h2>
        <p className={small}>Two minutes on last time, {day(recap!.lecture.started_at)}.</p>
        <div className="flex flex-wrap gap-2 mt-3">
          <button className={quiet} onClick={() => { setOpen('recap'); capture('recap_opened', { sections: recap!.sections.length, words: recap!.words.length, from: next ? 'timetable' : 'habit' }) }}>Read the recap</button>
          <button className={`${link} px-3`} onClick={() => dismiss(`recap:${recap!.lecture.id}`, 'recap')}>Not now</button>
        </div>
      </section>
    ),
    class: () => {
      const on = opening! <= 0
      const when = on ? `On now, until ${clock(new Date(endOf(next!)).toISOString())}` : `${localDate(new Date(next!.starts_at)) === today ? 'Today' : 'Tomorrow'}, ${clock(next!.starts_at)}`
      return (
        <section key="class" className={box}>
          <h2 className="text-[15px] font-semibold break-words">{on ? next!.title : `Next: ${next!.title}`}</h2>
          <p className={small}>{when}{next!.location ? `, ${next!.location}` : ''}</p>
        </section>
      )
    },
    dates: () => (
      <DatesCard key="dates" className={box} today={today} open={openDates} suggestion={suggestion} setDates={setDates} change={change} onAll={() => setOpen('dates')} />
    ),
    pick_up: () => {
      const l = left!.lecture
      const why = left!.reason === 'notes' ? 'Its notes have not been made yet.' : left!.reason === 'words' ? `${l.newWords} ${l.newWords === 1 ? 'word' : 'words'} to look over.` : 'Read it through while you still remember it.'
      const href = lecturePage ? `/history/${l.id}${left!.reason === 'words' ? '?tab=words' : ''}` : left!.reason === 'words' ? '/flashcards' : `/history?session=${l.id}`
      return (
        <section key="pick_up" className={box}>
          <h2 className="text-[15px] font-semibold">Pick up where you left off</h2>
          <p className={`${small} break-words`}>{l.name || l.subject || 'Lecture'}, {day(l.started_at)}. {why}</p>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <Link href={href} className={quiet} onClick={() => { markOpened(l.id); capture('pick_up_opened', { reason: left!.reason }) }}>Open the lecture</Link>
            <button className={`${link} px-3 min-h-10`} onClick={() => dismiss(`pick:${l.id}`, 'pick_up')}>Not now</button>
          </div>
        </section>
      )
    },
  }

  return (
    <div className="px-4 sm:px-6 pb-5">
      {shown.length > 0 && <div className={`grid gap-3 items-start ${shown.length > 1 ? 'sm:grid-cols-2' : ''}`}>{shown.map(k => cards[k]())}</div>}
      {deadlines && status}
      {failed && (
        <p role="alert" className="mt-3 text-[13px] dark:text-white/75 text-gray-700">
          Some of your dates and classes could not be loaded. <button className={`${link} min-h-10`} onClick={() => void load()}>Try again</button>
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 mt-1.5">
        {deadlines && dates && <button className={`${link} min-h-10`} onClick={() => setOpen('dates')}>{openDates.length ? `All your dates (${openDates.length})` : 'Add a date to remember'}</button>}
        {timetable && classes && <Link href="/timetable" className={`${link} min-h-10 inline-flex items-center`}>{classes.length ? 'Timetable' : 'Add your timetable'}</Link>}
      </div>
      {open === 'dates' && dates && <DatesSheet today={today} dates={dates} setDates={setDates} onClose={() => setOpen(null)} />}
      {open === 'recap' && recap && <RecapSheet {...recap} href={lecturePage ? `/history/${recap.lecture.id}` : `/history?session=${recap.lecture.id}`} onClose={() => setOpen(null)} />}
    </div>
  )
}
