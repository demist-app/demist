// GENERATED from web/lib/deadlines.ts by scripts/sync-shared.mjs. Do not edit here.
// Deadlines a lecturer said out loud. Pure: no React, no network.
//
// The date is a GUESS and is only ever offered as one, editable, beside the
// lecturer's own sentence. So parseDue's rule is: when a sentence could mean
// two different days, say nothing. A wrong date on a list of deadlines is
// worse than an empty one.
import { reminders } from './lectureNotes'

export type DeadlineStatus = 'open' | 'done' | 'hidden'
export interface Deadline {
  id: string
  session_id: string | null
  key: string
  title: string
  quote: string | null
  module: string | null
  due_on: string | null
  status: DeadlineStatus
}
export interface Suggestion {
  key: string
  session_id: string
  quote: string
  title: string
  module: string | null
  due: string | null
}

// ── Calendar days as whole numbers ───────────────────────────────────────────

const DAY = 86_400_000
const toN = (y: number, m: number, d: number): number | null => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() / DAY : null
}
const isoN = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return toN(y, m, d) }
const nIso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10)
const weekday = (n: number) => new Date(n * DAY).getUTCDay()
/** The Monday of this day's week. */
const monday = (n: number) => n - ((weekday(n) + 6) % 7)

/** The student's own calendar day, not UTC. */
export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// ── Reading a date out of a sentence ─────────────────────────────────────────

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
// Not "sat" or "sun": both are ordinary words.
const WD = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|mon|tues?|weds?|thu(?:rs?)?|fri)'
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const wdOf = (s: string) => DAYS.indexOf(s.slice(0, 3))
const NUM = '(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\\d{1,2})'
const NUMS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const numOf = (s: string) => NUMS[s] ?? Number(s)

const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth',
  'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth']

function normalise(sentence: string): string {
  let s = sentence.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
  s = s.replace(new RegExp(`\\b(twenty|thirty)[ -](${ORD.slice(0, 9).join('|')})\\b`, 'g'), (_, t, u) => `${(t === 'twenty' ? 20 : 30) + ORD.indexOf(u) + 1}th`)
    .replace(/\bthirtieth\b/g, '30th')
    .replace(new RegExp(`\\b(${ORD.join('|')})\\b`, 'g'), w => `${ORD.indexOf(w) + 1}th`)
  // Days that have already been, and days that come round every week.
  return s
    .replace(new RegExp(`\\b(?:last|past|previous)\\s+(?:${WD}|week|month|term|year)\\b`, 'g'), ' ')
    .replace(new RegExp(`\\b${WD}\\s+(?:just gone|gone|last)\\b`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:every|each)\\s+${WD}\\b`, 'g'), ' ')
    .replace(/\byesterday\b/g, ' ')
}

/**
 * The day a sentence says something is due, as YYYY-MM-DD, or null.
 * lectureDate: the day the lecture was given, in the student's own time.
 */
export function parseDue(sentence: string, lectureDate: string | Date): string | null {
  const from = isoN(typeof lectureDate === 'string' ? lectureDate : localDate(lectureDate))
  if (from == null) return null
  let s = normalise(sentence)
  const found: { at: number; day: number }[] = []
  // "Monday or Tuesday" is a question, not a date.
  let unsure = new RegExp(`\\b${WD} or (?:on )?${WD}\\b`).test(s)
  // Each match is blanked out, so "Friday the 12th of March" is read once.
  const take = (re: RegExp, read: (m: RegExpExecArray) => number | null | undefined) => {
    for (const m of [...s.matchAll(re)] as RegExpExecArray[]) {
      const day = read(m)
      if (day === undefined) continue
      if (day === null) unsure = true
      else found.push({ at: m.index, day })
      s = s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length)
    }
  }
  const agrees = (wd: string | undefined, day: number | null) => (day != null && wd && weekday(day) !== wdOf(wd) ? null : day)
  // A day and month with no year: the next one, unless that is most of a year
  // away, which means the lecturer was talking about one that has passed.
  const dated = (d: number, m: number, year?: string): number | null => {
    if (year) { const n = toN(Number(year), m, d); return n != null && n >= from && n - from <= 550 ? n : null }
    const y = new Date(from * DAY).getUTCFullYear()
    for (const n of [toN(y, m, d), toN(y + 1, m, d)]) if (n != null && n >= from) return n - from <= 280 ? n : null
    return null
  }
  const monthOf = (w: string) => MONTHS.indexOf(w.slice(0, 3)) + 1
  const maybe = "(?!\\s+(?:be|have|not|need|want|also|well|get|take|or)\\b)"   // "chapter 5 may be"

  take(/\b(20\d\d)-(\d\d)-(\d\d)\b/g, m => { const n = toN(+m[1], +m[2], +m[3]); return n != null && n >= from && n - from <= 550 ? n : null })
  take(new RegExp(`\\b(?:(${WD}),?\\s+(?:the\\s+)?)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${MONTH})\\b${maybe}(?:,?\\s+(20\\d\\d))?`, 'g'),
    m => agrees(m[1], dated(+m[2], monthOf(m[3]), m[4])))
  take(new RegExp(`\\b(?:(${WD}),?\\s+(?:the\\s+)?)?(${MONTH})\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:|\\s*(?:am|pm|weeks?|days?|marks?|points?)\\b)(?:,?\\s+(20\\d\\d))?`, 'g'),
    m => agrees(m[1], dated(+m[3], monthOf(m[2]), m[4])))
  // 12/3 is March in Britain and December in America. The lecture does not say
  // which, so only dates that read one way are used.
  take(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(20\d\d|\d\d))?(?![\d/])/g, m => {
    const a = +m[1], b = +m[2]
    if ((a === 24 && b === 7) || a === 0 || b === 0) return undefined   // 24/7
    if (a > 12 && b > 12) return undefined                              // a mark out of something
    if (a <= 12 && b <= 12 && a !== b) return null
    return dated(a > 12 ? a : b, a > 12 ? b : a, m[3] ? (m[3].length === 2 ? `20${m[3]}` : m[3]) : undefined)
  })
  // "on the 12th": the next 12th.
  take(new RegExp(`(?:\\b(${WD}),?\\s+(?:the\\s+)?|\\b(?:on|by|before|until|due)\\s+the\\s+)(\\d{1,2})(?:st|nd|rd|th)(?=\\s*(?:$|[.,;:!?]|(?:at|and|so|or|by|before|of (?:this|next) month|for|please|to|in|because|but|which|that)\\b))(\\s*of (?:this|next) month)?`, 'g'), m => {
    const d = new Date(from * DAY), day = +m[2]
    const skip = m[3]?.includes('next') ? 1 : 0
    for (let i = skip; i <= 2; i++) {
      const y = d.getUTCFullYear(), mo = d.getUTCMonth() + i
      const n = toN(y + Math.floor(mo / 12), (mo % 12) + 1, day)
      if (n == null || n < from) { if (m[3]) return null; continue }
      return agrees(m[1], n)
    }
    return null
  })

  const next = (wd: number) => from + ((wd - weekday(from) + 7) % 7 || 7)   // strictly after the lecture
  const inWeek = (wd: number, weeks: number) => monday(from) + weeks * 7 + ((wd + 6) % 7)
  take(new RegExp(`\\bin (${NUM}) weeks?'?(?: time)?,? on (${WD})\\b|\\b(${WD}) in (${NUM}) weeks'?(?: time)?\\b`, 'g'), m => inWeek(wdOf(m[2] ?? m[3]), numOf(m[1] ?? m[4])))
  take(new RegExp(`\\b(a week|a fortnight|two weeks) on (${WD})\\b`, 'g'), m => next(wdOf(m[2])) + (m[1] === 'a week' ? 7 : 14))
  take(new RegExp(`\\b(${NUM}) (days?|weeks?) from (?:today|now)\\b`, 'g'), m => from + numOf(m[1]) * (m[2].startsWith('week') ? 7 : 1))
  take(/\bday after tomorrow\b/g, () => from + 2)
  take(/\btomorrow\b/g, () => from + 1)
  take(/\b(?:today|tonight|this (?:afternoon|evening)|end of the day)\b/g, () => from)
  take(new RegExp(`\\b(?:in|within) (${NUM}) (days?|weeks?)'?(?: time)?\\b(?! or\\b)`, 'g'), m => from + numOf(m[1]) * (m[2].startsWith('week') ? 7 : 1))
  take(/\bin (?:a|one) fortnight(?:'s time)?\b/g, () => from + 14)

  // Weeks of term ("Friday of week 9") are the university's own numbering.
  if (!/\bweek (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/.test(s)) {
    take(new RegExp(`\\bnext week,?(?: on)?(?: the)? (${WD})\\b|\\b(${WD}),?(?: of)? next week\\b`, 'g'), m => inWeek(wdOf(m[1] ?? m[2]), 1))
    take(new RegExp(`\\b(${WD}) after next\\b`, 'g'), m => next(wdOf(m[1])) + 7)
    take(new RegExp(`\\b(${WD}) week\\b`, 'g'), m => next(wdOf(m[1])) + 7)
    // "Next Friday" said on a Monday usually means the week after. Offered, not assumed.
    take(new RegExp(`\\bnext (${WD})\\b`, 'g'), m => inWeek(wdOf(m[1]), 1))
    take(new RegExp(`\\bthis (?:coming )?(${WD})\\b`, 'g'), m => (weekday(from) === wdOf(m[1]) && !m[0].includes('coming') ? from : next(wdOf(m[1]))))
    // "Friday of reading week" is a day this cannot know.
    take(new RegExp(`\\b(${WD})\\b(?=\\s+(?:of|in)\\s+(?:the |reading|exam|term|enrichment|the last|the first))`, 'g'), () => null)
    take(new RegExp(`\\b(${WD})\\b`, 'g'), m => next(wdOf(m[1])))
  }

  if (unsure) return null
  const pick = (list: { day: number }[]) => { const days = new Set(list.map(f => f.day)); return days.size === 1 ? list[0].day : null }
  const only = pick(found)
  if (only != null) return nIso(only)
  if (found.length < 2) return null
  // Several days: the one said straight after "due", "by" or "moved to".
  const original = normalise(sentence)
  const cued = found.filter(f => /\b(?:due|by|before|until|deadline(?:'s| is| will be)?|to|now|no later than)\s*(?:(?:on|by|at|in|the|end|of|now|\d{1,2}(?::\d\d)?\s*(?:am|pm)?|noon|midday|midnight)[\s,]+)*$/.test(original.slice(0, f.at)))
  const said = pick(cued)
  return said != null ? nIso(said) : null
}

/** A clock time in the sentence as HH:MM, only when it can be read one way. */
export function parseTime(sentence: string): string | null {
  const s = sentence.toLowerCase()
  const times = new Set<string>()
  for (const m of s.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\b|p\.?m\b)/g)) {
    const h = +m[1]
    if (h >= 1 && h <= 12 && +(m[2] ?? 0) < 60) times.add(`${String((h % 12) + (m[3][0] === 'p' ? 12 : 0)).padStart(2, '0')}:${m[2] ?? '00'}`)
  }
  for (const m of s.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*(?:a\.?m|p\.?m))/g)) if (+m[1] >= 13 || m[1].startsWith('0')) times.add(`${m[1].padStart(2, '0')}:${m[2]}`)
  if (/\b(?:noon|midday)\b/.test(s)) times.add('12:00')
  if (/\bmidnight\b/.test(s)) times.add('23:59')
  return times.size === 1 ? [...times][0] : null
}

// ── Which reminders are deadlines ────────────────────────────────────────────

const WORK = String.raw`(?:lab reports?|case stud(?:y|ies)|problem (?:sets?|sheets?)|take-?home|literature reviews?|essays?|reports?|assignments?|coursework|worksheets?|presentations?|posters?|projects?|dissertations?|thesis|proposals?|drafts?|homework|portfolios?|reflections?|reviews?|exams?|mid-? ?terms?|tests?|quiz(?:zes)?|abstracts?|exercises?|papers?|bibliograph(?:y|ies)|write-?ups?)`
const BEFORE = String.raw`(?:(?:first|second|third|final|group|individual|draft|research|lab|reflective|mock|online|annotated|practice|short|formative|summative|written|critical|class|weekly)\s+)*`
const TITLE = new RegExp(String.raw`\b(${BEFORE}${WORK}(?:\s+(?:\d{1,2}|one|two|three|four))?)\b`, 'i')
const CUE = /\b(?:is|are|'s|be|all|also|now)\s+due\b|\bdue (?:on|by|in|next|this|date|at|before|until|tomorrow|today|tonight|the)\b|\bdeadline\b|\bsubmi(?:t|ssions?|tted)\b|\b(?:hand|handed|handing|hand it|turn it|turn|turned)\b.{0,30}\bin\b|\bturnitin\b|à rendre\b|date limite/i
const SAT = /\b(?:exam|mid-? ?term|test|quiz|presentations?)\b/i

export function isDeadline(sentence: string, lectureDate: string | Date): boolean {
  // "This is due to the war" is an explanation, not a due date.
  const s = sentence.replace(/[’‘]/g, "'").replace(/\bdue to\b/gi, ' ')
  const due = parseDue(s, lectureDate)
  if (/\b(?:not|isn't|aren't) due (?:on|this|next|today|tomorrow)?\b/i.test(s) && !/\buntil\b/i.test(s)) return false
  if (!due && (/\?\s*$/.test(s) || /\b(?:was|were) (?:all )?due\b|\bha(?:s|ve) (?:now )?(?:passed|gone)\b|\blast (?:week|month|year|term|mon|tues|wednes|thurs|fri|satur|sun)|\byesterday\b/i.test(s))) return false
  if (CUE.test(s)) return new RegExp(String.raw`\b${WORK}\b|\byou(?:r|'ll)?\b|\b(?:it|this|that|these|those|they)(?:'s| is| are|'re) (?:all )?due\b|à rendre|date limite`, 'i').test(s) || (!!due && /\bdeadline\b/i.test(s))
  // An exam with a day attached is a date to keep too.
  return !!due && SAT.test(s) && /\b(?:is|are|will be|be|'s|takes? place)\b/i.test(s)
}

export function titleFor(sentence: string): string {
  const t = TITLE.exec(sentence.replace(/\s+/g, ' '))?.[1]
  if (!t) return 'Something to hand in'
  const time = parseTime(sentence)
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() + (time ? `, by ${time}` : '')
}

/** Same lecture, same sentence, same key. A code, so refusing a sentence stores none of it. */
export function keyFor(sessionId: string, quote: string): string {
  const s = quote.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  let a = 0x811c9dc5, b = 0x01000193
  for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 0x01000193); b = Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995) + i | 0 }
  return `said:${sessionId}:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

export interface SaidIn { id: string; subject: string | null; started_at: string; transcript: string | null }

/** Sentences worth offering, soonest first, leaving out anything already answered or already past. */
export function suggestionsFrom(lectures: SaidIn[], known: Pick<Deadline, 'key' | 'due_on' | 'title'>[], today: string): Suggestion[] {
  const keys = new Set(known.map(k => k.key))
  // "Essay on the 12th", said again a week later, is the same essay.
  const dates = new Set(known.filter(k => k.due_on).map(k => `${k.due_on}|${plain(k.title)}`))
  const out: Suggestion[] = []
  for (const l of lectures) {
    const day = localDate(new Date(l.started_at))
    for (const quote of reminders(l.transcript, 60)) {
      if (!isDeadline(quote, day)) continue
      const key = keyFor(l.id, quote), due = parseDue(quote, day), title = titleFor(quote)
      const same = `${due}|${plain(title)}`
      if (keys.has(key) || (due && (due < today || dates.has(same)))) continue
      keys.add(key); if (due) dates.add(same)
      out.push({ key, session_id: l.id, quote, title, module: l.subject, due })
    }
  }
  return out.sort((x, y) => (x.due ?? '9').localeCompare(y.due ?? '9'))
}
const plain = (t: string) => t.toLowerCase().replace(/, by \d\d:\d\d$/, '').trim()

// ── Showing them ─────────────────────────────────────────────────────────────

/** Open ones, soonest first, undated last. */
export const inOrder = (list: Deadline[]) =>
  list.filter(d => d.status === 'open').sort((a, b) => (a.due_on ?? '9').localeCompare(b.due_on ?? '9') || a.title.localeCompare(b.title))

export function dueWords(due: string | null, today: string): string {
  if (!due) return 'No date yet'
  const n = isoN(due), t = isoN(today)
  if (n == null || t == null) return 'No date yet'
  const d = new Date(n * DAY)
  const date = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...(due.slice(0, 4) !== today.slice(0, 4) && Math.abs(n - t) > 180 ? { year: 'numeric' } : {}) })
  // Late is said once, plainly. The student already knows.
  if (n < t) return `Was due ${date}`
  return n === t ? 'Today' : n === t + 1 ? 'Tomorrow' : date
}

/** Days from today; negative when it has passed, null with no date. */
export function daysTo(due: string | null, today: string): number | null {
  const n = due ? isoN(due) : null, t = isoN(today)
  return n == null || t == null ? null : n - t
}
