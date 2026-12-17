// "Remind me at my next lecture": a calendar event the student adds to their
// own calendar, so the reminder reaches them without relying on email.
//
// WHY (2026-12-17). In the 30 days to 16 Dec, 31 of 51 people whose first
// recording was live stopped it within a minute, and replays show why: they
// try it with no lecture playing, see it work, and leave. Hardly any come back
// for a real lecture, and study emails get no real clicks
// (project_pro_conversion). A calendar alert at the start of their next
// lecture is the reminder they asked for, delivered by their own calendar.
//
// Times are FLOATING (no Z, no TZID): "09:00 on Mondays" stays 09:00 local
// time on the student's device, across clock changes, which a UTC time would
// not. Google, Apple and Outlook all read floating times as local.

export const REMINDER_URL = 'https://www.demist.app/dashboard?utm_source=calendar&utm_medium=reminder'
const TITLE = 'Lecture: open Demist'
const DETAILS = `Open Demist and press record as the lecture starts.\n${REMINDER_URL}`

/** "20270111T090000": the next given weekday (0 = Sunday) at HH:MM, local time. */
export function nextStart(day: number, time: string, now = new Date()): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (!m || day < 0 || day > 6) return null
  const h = Number(m[1]), min = Number(m[2])
  if (h > 23 || min > 59) return null
  const d = new Date(now)
  d.setHours(h, min, 0, 0)
  let add = (day - d.getDay() + 7) % 7
  if (add === 0 && d <= now) add = 7
  d.setDate(d.getDate() + add)
  return stamp(d)
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}00`
}

/** One hour after a floating start, as a floating stamp. */
export function endOf(start: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})00$/.exec(start)
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) + 1, Number(m[5]))
  return stamp(d)
}

export function googleCalendarUrl(start: string, weekly: boolean): string | null {
  const end = endOf(start)
  if (!end) return null
  const q = new URLSearchParams({ action: 'TEMPLATE', text: TITLE, details: DETAILS, dates: `${start}/${end}` })
  if (weekly) q.set('recur', 'RRULE:FREQ=WEEKLY')
  return `https://calendar.google.com/calendar/render?${q.toString()}`
}

/** Served by app/api/calendar so it also opens from the Windows app. */
export function icsUrl(start: string, weekly: boolean): string {
  return `https://www.demist.app/api/calendar?start=${start}${weekly ? '&weekly=1' : ''}`
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')

export function icsText(start: string, weekly: boolean, now = new Date()): string | null {
  const end = endOf(start)
  if (!end) return null
  const utc = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Graceful Minds//Demist//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${start}-${Math.random().toString(36).slice(2, 10)}@demist.app`,
    `DTSTAMP:${utc}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    ...(weekly ? ['RRULE:FREQ=WEEKLY'] : []),
    `SUMMARY:${esc(TITLE)}`,
    `DESCRIPTION:${esc(DETAILS)}`,
    `URL:${REMINDER_URL}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc('Lecture soon: open Demist')}`,
    'TRIGGER:-PT10M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}

// RFC 5545: lines over 75 octets continue on the next line after a space.
// Outlook rejects files that skip this. Text here is ASCII, so octets = chars.
function fold(line: string): string {
  const parts = [line.slice(0, 75)]
  for (let i = 75; i < line.length; i += 74) parts.push(' ' + line.slice(i, i + 74))
  return parts.join('\r\n')
}
