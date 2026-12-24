'use client'

// "When is your next lecture?" for people who have tried Demist but not yet
// used it in a real lecture (no recording of 5 minutes or more). Adds a
// weekly event to their own calendar with a link back. Why and how:
// lib/lectureReminder.ts.
//
// Gone for good once added; dismissing it hides it for 14 days.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { capture } from '@/lib/analytics'
import { useFeature } from '@/lib/useFeature'
import { loadClasses } from '@/lib/studyPlan'
import { googleCalendarUrl, icsUrl, nextStart } from '@/lib/lectureReminder'

const KEY = 'demist_lecture_reminder'   // 'added', or when dismissed (ms)
const HIDE_MS = 14 * 86_400_000
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function defaultDay(): number {
  const d = (new Date().getDay() + 1) % 7   // tomorrow
  return d === 0 || d === 6 ? 1 : d          // weekend: Monday
}

export function NextLectureReminder() {
  const [show, setShow] = useState(false)
  const [day, setDay] = useState(defaultDay)
  const [time, setTime] = useState('09:00')
  const [weekly, setWeekly] = useState(true)
  const [added, setAdded] = useState(false)
  const timetable = useFeature('timetable')
  const [known, setKnown] = useState(false)

  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY)
      if (v === 'added' || (v && Date.now() - Number(v) < HIDE_MS)) return
    } catch { return }
    setShow(true)
    capture('lecture_reminder_shown', {})
  }, [])

  // Someone whose timetable is here has already answered the question.
  useEffect(() => {
    if (!timetable || !show) return
    let gone = false
    void loadClasses().then(c => { if (!gone && c?.some(x => Date.parse(x.starts_at) > Date.now())) setKnown(true) })
    return () => { gone = true }
  }, [timetable, show])

  if (!show || known) return null

  const start = nextStart(day, time)
  const add = (via: 'google' | 'ics') => {
    if (!start) return
    const url = via === 'google' ? googleCalendarUrl(start, weekly) : icsUrl(start, weekly)
    if (!url) return
    window.open(url, '_blank', 'noopener,noreferrer')
    try { localStorage.setItem(KEY, 'added') } catch { /* shown again next visit */ }
    capture('lecture_reminder_added', { via, weekly, day: DAYS[day], hour: Number(time.split(':')[0]) })
    setAdded(true)
  }
  const dismiss = () => {
    try { localStorage.setItem(KEY, String(Date.now())) } catch { /* fine */ }
    capture('lecture_reminder_dismissed', {})
    setShow(false)
  }

  const field = 'rounded-lg px-2.5 py-1.5 text-[13px] dark:bg-white/[0.06] bg-[#F7F5FB] border dark:border-white/[0.1] border-black/[0.12] dark:text-white text-gray-900'
  const button = 'px-3.5 py-2 rounded-xl text-[12px] font-semibold transition-[filter] disabled:opacity-40'

  return (
    <div className="mx-4 sm:mx-6 mt-4 flex justify-center">
      <div className="w-full max-w-xl rounded-2xl px-4 py-3.5 dark:bg-white/[0.04] bg-white border dark:border-white/[0.08] border-black/[0.08]">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0" aria-live="polite">
            <p className="text-[14px] font-semibold dark:text-white text-gray-900">
              {added ? 'Reminder added' : 'When is your next lecture?'}
            </p>
            <p className="text-[12px] dark:text-white/60 text-gray-600 mt-0.5 leading-relaxed">
              {added
                ? 'Your calendar will remind you, with a link back here. Press record as the lecture starts.'
                : 'Demist shows what it can do in a real lecture. Add it to your calendar and you will get a reminder 10 minutes before, with a link back here.'}
            </p>
          </div>
          <button onClick={added ? () => setShow(false) : dismiss} aria-label="Close" className="shrink-0 w-7 h-7 -mr-1 -mt-1 rounded-full flex items-center justify-center dark:text-white/50 text-gray-500 hover:dark:bg-white/[0.06] hover:bg-black/[0.04]">
            ×
          </button>
        </div>
        {!added && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="nlr-day">Day</label>
            <select id="nlr-day" value={day} onChange={e => setDay(Number(e.target.value))} className={field}>
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
            <label className="sr-only" htmlFor="nlr-time">Time</label>
            <input id="nlr-time" type="time" value={time} onChange={e => setTime(e.target.value)} className={field} />
            <label className="flex items-center gap-1.5 text-[12px] dark:text-white/70 text-gray-700 mr-auto">
              <input type="checkbox" checked={weekly} onChange={e => setWeekly(e.target.checked)} />
              Every week
            </label>
            <button disabled={!start} onClick={() => add('google')} className={`${button} bg-brand-600 hover:brightness-110 text-white`}>
              Google Calendar
            </button>
            <button disabled={!start} onClick={() => add('ics')} className={`${button} dark:bg-white/[0.08] bg-[#F3F0F8] dark:text-white text-gray-900 hover:brightness-95`}>
              Apple or Outlook
            </button>
          </div>
        )}
        {!added && timetable && (
          <Link href="/timetable" className="mt-1.5 min-h-10 inline-flex items-center text-[13px] font-medium text-brand-700 dark:text-brand-300 hover:opacity-80">Or add your whole timetable</Link>
        )}
      </div>
    </div>
  )
}
