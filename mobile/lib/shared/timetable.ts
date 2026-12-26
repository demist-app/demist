// GENERATED from web/lib/timetable.ts by scripts/sync-shared.mjs. Do not edit here.
// Reads the calendar file (.ics) a university timetable gives, on the
// student's own computer. Pure: no React, no network, nothing leaves here.
//
// WHY its own reader: these files come from Outlook, Google, MyTimetable,
// CELCAT and Scientia, and each bends the standard (RFC 5545) differently.
// What has to be right is the time on the wall: a 10:00 lecture is at 10:00
// every week, including the week after the clocks change.
import { ACTIVITY, type ClassEntry } from './classNow'

export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_ENTRIES = 1000
export const MONTHS_AHEAD = 6
// Keeps a strange file from filling the computer's memory before the student
// has chosen anything. The 1000 above is applied to what they tick.
const MAX_READ = 20_000

export type NewEntry = Omit<ClassEntry, 'id'>
export interface ReadEntry extends NewEntry { looksLikeClass: boolean }
export type ReadResult =
  | { ok: false; why: 'too_big' | 'zip' | 'not_calendar' | 'empty' }
  | { ok: true; entries: ReadEntry[]; allDay: number; cancelled: number; onceOnly: number; unreadable: number; timetableFile: boolean }

const MIN = 60_000, DAY = 86_400_000

// ── Lines ────────────────────────────────────────────────────────────────────

interface Prop { name: string; params: Record<string, string>; value: string }

function parseLine(line: string): Prop | null {
  // The value starts at the first colon outside quotes: Outlook writes
  // TZID="(UTC+00:00) Dublin, Edinburgh, Lisbon, London".
  let quoted = false, colon = -1
  const cuts: number[] = []
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') quoted = !quoted
    else if (!quoted && c === ';') cuts.push(i)
    else if (!quoted && c === ':') { colon = i; break }
  }
  if (colon < 1) return null
  const [name, ...rest] = [0, ...cuts.map(c => c + 1)].map((from, i) => line.slice(from, cuts[i] ?? colon))
  const params: Record<string, string> = {}
  for (const p of rest) { const eq = p.indexOf('='); if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '') }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) }
}

const text = (v: string | undefined) => (v ?? '').replace(/\\([nN,;\\])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c))
const oneLine = (v: string) => v.replace(/\s+/g, ' ').trim()

// ── Times ────────────────────────────────────────────────────────────────────
// "Wall" is what a clock on the wall says, held as if it were UTC so that
// adding a day is always 24 hours. It becomes a real moment only at the end.

interface When { wall: number; utc: boolean; dateOnly: boolean }

function parseWhen(v: string): When | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v.trim())
  if (!m) return null
  const [y, mo, d, h, mi] = [1, 2, 3, 4, 5].map(i => Number(m[i] ?? 0))
  if (y < 1600 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59) return null
  return { wall: Date.UTC(y, mo - 1, d, h, mi), utc: !!m[7], dateOnly: m[4] === undefined }
}

interface Rule { start: number; offset: number; month: number; day: number; nth: number; repeats: boolean; until: number }
type Zone = { iana: string } | { rules: Rule[] }
const UTC: Zone = { iana: 'UTC' }

const formats = new Map<string, Intl.DateTimeFormat | null>()
function format(iana: string): Intl.DateTimeFormat | null {
  if (!formats.has(iana)) {
    let f: Intl.DateTimeFormat | null = null
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: iana, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }) } catch { /* not a zone this computer knows */ }
    formats.set(iana, f)
  }
  return formats.get(iana)!
}
// Clocks change on the hour, so one answer holds for a whole hour. Without
// this a 5 MB file took 14 seconds to read.
const offsets = new Map<string, number>()
function offsetAt(moment: number, iana: string): number {
  const key = `${iana}|${Math.floor(moment / 3_600_000)}`
  let o = offsets.get(key)
  if (o === undefined) { if (offsets.size > 50_000) offsets.clear(); offsets.set(key, o = readOffset(moment, iana)) }
  return o
}
function readOffset(moment: number, iana: string): number {
  const p: Record<string, number> = {}
  for (const x of format(iana)!.formatToParts(moment)) p[x.type] = Number(x.value)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(moment / 1000) * 1000
}

const nthDay = (y: number, month: number, day: number, nth: number): number => {
  if (nth > 0) { const first = new Date(Date.UTC(y, month - 1, 1)); return first.getTime() + (((day - first.getUTCDay() + 7) % 7) + (nth - 1) * 7) * DAY }
  const last = new Date(Date.UTC(y, month, 0))
  return last.getTime() - (((last.getUTCDay() - day + 7) % 7) + (-nth - 1) * 7) * DAY
}

function toMoment(wall: number, zone: Zone): number {
  if ('iana' in zone) {
    if (zone.iana === 'UTC') return wall
    const first = wall - offsetAt(wall, zone.iana)
    return wall - offsetAt(first, zone.iana)
  }
  // The file's own clock-change rules: whichever change came last before this.
  let best = -Infinity, offset = zone.rules[0].offset
  const year = new Date(wall).getUTCFullYear()
  for (const r of zone.rules) {
    const times = r.repeats ? [year - 1, year].map(y => nthDay(y, r.month, r.day, r.nth) + (r.start % DAY + DAY) % DAY) : [r.start]
    for (const t of times) if (t <= wall && t >= r.start && t <= r.until && t > best) { best = t; offset = r.offset }
  }
  return wall - offset
}

// Outlook names zones the way Windows does. Common ones for where students
// are; anything else falls back to the rules written in the file itself.
const WINDOWS: Record<string, string> = {
  'gmt standard time': 'Europe/London', 'greenwich standard time': 'Africa/Abidjan', 'w. europe standard time': 'Europe/Berlin',
  'romance standard time': 'Europe/Paris', 'central europe standard time': 'Europe/Budapest', 'central european standard time': 'Europe/Warsaw',
  'e. europe standard time': 'Europe/Chisinau', 'gtb standard time': 'Europe/Athens', 'fle standard time': 'Europe/Kiev', 'turkey standard time': 'Europe/Istanbul',
  'russian standard time': 'Europe/Moscow', 'israel standard time': 'Asia/Jerusalem', 'egypt standard time': 'Africa/Cairo', 'south africa standard time': 'Africa/Johannesburg',
  'w. central africa standard time': 'Africa/Lagos', 'e. africa standard time': 'Africa/Nairobi', 'morocco standard time': 'Africa/Casablanca',
  'arab standard time': 'Asia/Riyadh', 'arabian standard time': 'Asia/Dubai', 'pakistan standard time': 'Asia/Karachi', 'india standard time': 'Asia/Kolkata',
  'sri lanka standard time': 'Asia/Colombo', 'nepal standard time': 'Asia/Kathmandu', 'bangladesh standard time': 'Asia/Dhaka', 'se asia standard time': 'Asia/Bangkok',
  'china standard time': 'Asia/Shanghai', 'singapore standard time': 'Asia/Singapore', 'taipei standard time': 'Asia/Taipei', 'tokyo standard time': 'Asia/Tokyo', 'korea standard time': 'Asia/Seoul',
  'aus eastern standard time': 'Australia/Sydney', 'e. australia standard time': 'Australia/Brisbane', 'cen. australia standard time': 'Australia/Adelaide',
  'w. australia standard time': 'Australia/Perth', 'tasmania standard time': 'Australia/Hobart', 'new zealand standard time': 'Pacific/Auckland',
  'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago', 'mountain standard time': 'America/Denver', 'us mountain standard time': 'America/Phoenix',
  'pacific standard time': 'America/Los_Angeles', 'atlantic standard time': 'America/Halifax', 'newfoundland standard time': 'America/St_Johns', 'alaskan standard time': 'America/Anchorage',
  'hawaiian standard time': 'Pacific/Honolulu', 'canada central standard time': 'America/Regina', 'e. south america standard time': 'America/Sao_Paulo',
  'argentina standard time': 'America/Buenos_Aires', 'sa pacific standard time': 'America/Bogota', 'central standard time (mexico)': 'America/Mexico_City',
}

interface FileZone { lic: string | null; rules: Rule[] }

function zoneFor(tzid: string | undefined, file: Map<string, FileZone>, local: Zone): Zone {
  if (!tzid) return local
  const own = file.get(tzid)
  const changes = own ? new Set(own.rules.map(r => r.offset)).size > 1 : false
  const id = tzid.trim()
  if (/^(?:utc|gmt|z|zulu|etc\/(?:utc|gmt)|coordinated universal time)$/i.test(id)) return changes ? { rules: own!.rules } : UTC
  const known = WINDOWS[id.toLowerCase()]
  if (known && format(known)) return { iana: known }
  // "/freeassociation.sourceforge.net/Europe/London"
  const bits = id.split('/').filter(Boolean)
  for (const c of [id, bits.slice(-3).join('/'), bits.slice(-2).join('/'), own?.lic ?? '']) if (c.includes('/') && format(c)) return { iana: c }
  if (own?.rules.length) return { rules: own.rules }
  if (/\b(?:london|edinburgh)\b/i.test(id)) return { iana: 'Europe/London' }
  return format(id) ? { iana: id } : local
}

// ── Repeats ──────────────────────────────────────────────────────────────────

const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const pairs = (v: string) => Object.fromEntries(v.toUpperCase().split(';').map(p => p.split('=') as [string, string]).filter(p => p.length === 2))

/** Wall times of a weekly or daily repeat inside [from, to]; null when it repeats some other way. */
function repeats(rule: Record<string, string>, start: When, zone: Zone, from: number, to: number): number[] | null {
  if (rule.FREQ !== 'WEEKLY' && rule.FREQ !== 'DAILY') return null
  const every = Math.max(1, Math.floor(Number(rule.INTERVAL)) || 1)
  const count = rule.COUNT ? Number(rule.COUNT) || 0 : Infinity
  const until = rule.UNTIL ? parseWhen(rule.UNTIL) : null
  const tooLate = (w: number) => !until ? false
    : until.dateOnly ? w >= until.wall + DAY
    : until.utc && !start.utc ? toMoment(w, zone) > until.wall
    : w > until.wall
  const named = (rule.BYDAY ?? '').split(',').map(d => WD.indexOf(d.replace(/^[-+]?\d+/, ''))).filter(d => d >= 0)
  const time = start.wall % DAY, first = start.wall - time
  const out: number[] = []
  let seen = 0
  // False when the repeat has finished.
  const add = (w: number): boolean => {
    if (w < start.wall) return true
    if (++seen > count || w > to || tooLate(w)) return false
    if (w >= from) out.push(w)
    return out.length < MAX_READ
  }
  if (rule.FREQ === 'DAILY') {
    for (let d = first; ; d += every * DAY) {
      if (named.length && !named.includes(new Date(d).getUTCDay())) { if (d > to) break; continue }
      if (!add(d + time)) break
    }
    return out
  }
  const weekStart = Math.max(0, WD.indexOf(rule.WKST ?? 'MO'))
  const place = (d: number) => (d - weekStart + 7) % 7
  const days = [...new Set(named.length ? named : [new Date(first).getUTCDay()])].map(place).sort((a, b) => a - b)
  for (let w = first - place(new Date(first).getUTCDay()) * DAY; w <= to; w += every * 7 * DAY)
    for (const d of days) if (!add(w + d * DAY + time)) return out
  return out
}

// ── The file ─────────────────────────────────────────────────────────────────

interface Event {
  uid: string; title: string; location: string; description: string; cancelled: boolean; hidden: boolean
  start: When; zone: Zone; length: number | null; rule: string; dates: { p: Prop; out: boolean }[]
  replaces: Prop | null; sequence: number
}

const CANCELLED = /^\s*[[(]?cancell?ed\b/i
const CODED = new RegExp(String.raw`(?<![\p{L}\p{N}])[A-Z]{3,5}[ -]?\d{3,6}`, 'u')
const CLASSY = new RegExp(String.raw`(?<![\p{L}])${ACTIVITY}(?![\p{L}])`, 'iu')
const TIMETABLE_MAKER = /celcat|scientia|syllabus ?plus|mytimetable|eveoh|semestry|timetable|allocate|timeedit|untis/i

function duration(v: string): number | null {
  const m = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(v.trim())
  return m ? (Number(m[1] ?? 0) * 7 * 1440 + Number(m[2] ?? 0) * 1440 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)) * MIN : null
}

const hash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36) }
const fitUid = (uid: string) => (uid.length <= 400 ? uid : `${uid.slice(0, 380)}~${hash(uid)}`)

/** What the class is called without "Lecture" and group numbers; the calendar's own Module line when the title says only "Lecture". */
export function moduleOf(title: string, description = ''): string {
  const tidy = (t: string) => oneLine(t
    .replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${ACTIVITY}(?![\p{L}])[\s/_.-]*(?:(?:group|grp)\s*)?(?:\d{1,2}(?!\d)|[A-Z](?![\p{L}]))?`, 'giu'), ' ')
    .replace(/\bweek\s*\d+\b/gi, ' ').replace(/\(\s*\)|\[\s*\]/g, ' '))
    .replace(/[-–:/|_]+(?=\s|$)/g, ' ').replace(/\s+/g, ' ').replace(/^[-–:/|,_\s]+|[-–:/|,_\s]+$/g, '')
  const mine = tidy(title)
  if (/[\p{L}]{2}/u.test(mine)) return mine.slice(0, 120)
  const said = /^\s*(?:module|course|unit|subject)(?:\s*(?:name|title|code|description))?s?\s*[:=]\s*(.+)$/im.exec(description)?.[1]
  return ((said && tidy(said)) || oneLine(title)).slice(0, 120)
}

export function readCalendar(raw: string, opts: { now?: Date; localZone?: string } = {}): ReadResult {
  if (raw.length > MAX_FILE_BYTES) return { ok: false, why: 'too_big' }
  if (raw.startsWith('PK')) return { ok: false, why: 'zip' }
  if (!/^\s*BEGIN:VCALENDAR/im.test(raw.slice(0, 5000))) return { ok: false, why: 'not_calendar' }
  // A long line carries on after a line break and one space.
  const lines = raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')

  const now = opts.now ?? new Date()
  const from = new Date(now); from.setHours(0, 0, 0, 0)
  const to = new Date(from); to.setMonth(to.getMonth() + MONTHS_AHEAD)
  const localId = opts.localZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  let local: Zone = { iana: format(localId) ? localId : 'UTC' }

  const zones = new Map<string, FileZone>()
  const blocks: Prop[][] = []
  let madeBy = '', allCancelled = false
  {
    const stack: string[] = []
    let event: Prop[] | null = null, tz: { id: string; zone: FileZone } | null = null, part: Prop[] = []
    for (const line of lines) {
      if (!line) continue
      const p = parseLine(line)
      if (!p) continue
      if (p.name === 'BEGIN') {
        const what = p.value.trim().toUpperCase()
        // A file cut off mid-event: start again rather than nest forever.
        if (what === 'VEVENT') { event = []; stack.length = 0 }
        if (what === 'VTIMEZONE') tz = { id: '', zone: { lic: null, rules: [] } }
        if (what === 'STANDARD' || what === 'DAYLIGHT') part = []
        stack.push(what); continue
      }
      if (p.name === 'END') {
        const what = p.value.trim().toUpperCase()
        if (what === 'VEVENT' && event) { blocks.push(event); event = null }
        if ((what === 'STANDARD' || what === 'DAYLIGHT') && tz) { const r = zoneRule(part); if (r) tz.zone.rules.push(r) }
        if (what === 'VTIMEZONE' && tz) { if (tz.id) zones.set(tz.id, tz.zone); tz = null }
        stack.pop(); continue
      }
      const inside = stack[stack.length - 1]
      if (event) { if (inside === 'VEVENT') event.push(p) }        // not the alarm inside it
      else if (inside === 'STANDARD' || inside === 'DAYLIGHT') part.push(p)
      else if (tz) { if (p.name === 'TZID') tz.id = p.value.trim(); if (p.name === 'X-LIC-LOCATION') tz.zone.lic = p.value.trim() }
      else if (p.name === 'PRODID' || p.name === 'X-WR-CALNAME') madeBy += ` ${p.value}`
      else if (p.name === 'METHOD') allCancelled = p.value.trim().toUpperCase() === 'CANCEL'
      else if (p.name === 'X-WR-TIMEZONE' && format(p.value.trim())) local = { iana: p.value.trim() }
    }
  }
  if (!blocks.length) return { ok: false, why: 'empty' }

  let unreadable = 0, allDay = 0, cancelled = 0, onceOnly = 0
  const events: Event[] = []
  for (const b of blocks) {
    const one = (n: string) => b.find(p => p.name === n)
    const s = one('DTSTART'), start = s ? parseWhen(s.value) : null
    if (!s || !start) { unreadable++; continue }
    if (start.dateOnly) { allDay++; continue }                     // reading week, birthdays: not a class
    const zone = start.utc ? UTC : zoneFor(s.params.TZID, zones, local)
    const e = one('DTEND'), end = e ? parseWhen(e.value) : null, d = one('DURATION')
    let length = d ? duration(d.value) : null
    if (e && end) length = toMoment(end.wall, end.utc ? UTC : zoneFor(e.params.TZID, zones, local)) - toMoment(start.wall, zone)
    if (length != null && length >= 20 * 60 * MIN) { allDay++; continue }
    if (length != null && length <= 0) length = null
    const title = oneLine(text(one('SUMMARY')?.value)) || 'No title'
    events.push({
      uid: one('UID')?.value.trim() || `none-${hash(title + s.value)}`, title, zone, start, length,
      location: oneLine(text(one('LOCATION')?.value)), description: text(one('DESCRIPTION')?.value),
      cancelled: allCancelled || /cancel/i.test(one('STATUS')?.value ?? '') || CANCELLED.test(title),
      hidden: /private|confidential/i.test(one('CLASS')?.value ?? ''),
      rule: one('RRULE')?.value ?? '',
      dates: b.filter(p => p.name === 'EXDATE' || p.name === 'RDATE').map(p => ({ p, out: p.name === 'EXDATE' })),
      replaces: one('RECURRENCE-ID') ?? null, sequence: Number(one('SEQUENCE')?.value) || 0,
    })
  }

  // Changed single dates, by event: the original slot goes, the new one stands on its own.
  const byUid = new Map<string, Event[]>()
  for (const e of events) if (e.replaces) byUid.set(e.uid, [...(byUid.get(e.uid) ?? []), e])
  const goneUids = new Set(events.filter(e => e.cancelled && !e.replaces).map(e => e.uid))

  const timetableFile = TIMETABLE_MAKER.test(madeBy)
  const found = new Map<string, ReadEntry & { seq: number }>()
  const put = (e: Event, start: number) => {
    const end = e.length == null ? null : start + e.length
    if ((end ?? start) < from.getTime() || start > to.getTime() || found.size >= MAX_READ) return
    const iso = new Date(start).toISOString()
    let uid = fitUid(e.uid), key = `${uid}|${iso}`
    const was = found.get(key)
    if (was && was.title !== e.title.slice(0, 200)) { uid = `${uid.slice(0, 380)}~${hash(e.title)}`; key = `${uid}|${iso}` }   // some exports give every event one id
    else if (was && was.seq > e.sequence) return
    found.set(key, {
      uid, title: e.title.slice(0, 200), module: moduleOf(e.title, e.description) || null, location: e.location.slice(0, 200) || null,
      starts_at: iso, ends_at: end == null ? null : new Date(end).toISOString(), seq: e.sequence,
      looksLikeClass: !e.hidden && !/\bflight\b/i.test(e.title) && (timetableFile || CODED.test(e.title) || CLASSY.test(e.title)),
    })
  }
  const moments = (p: Prop, e: Event): { at: Set<number>; days: Set<number> } => {
    const at = new Set<number>(), days = new Set<number>()
    for (const v of p.value.split(',')) {
      const w = parseWhen(v.split('/')[0])
      if (!w) continue
      if (w.dateOnly) days.add(w.wall)
      else at.add(toMoment(w.wall, w.utc ? UTC : p.params.TZID ? zoneFor(p.params.TZID, zones, local) : e.zone))
    }
    return { at, days }
  }

  // A day's margin, because a wall time and the real moment can differ by most of one.
  const lo = from.getTime() - 2 * DAY, hi = to.getTime() + DAY
  for (const e of events) {
    if (found.size >= MAX_READ) break
    if (e.cancelled || goneUids.has(e.uid)) { cancelled++; continue }
    if (e.replaces) { put(e, toMoment(e.start.wall, e.zone)); continue }
    let walls = [e.start.wall]
    if (e.rule) {
      const r = repeats(pairs(e.rule), e.start, e.zone, lo, hi)
      if (r) walls = r
      else if (e.start.wall >= lo && e.start.wall <= hi) onceOnly++
    }
    const outAt = new Set<number>(), outDays = new Set<number>(), extra: number[] = []
    for (const { p, out } of e.dates) {
      const m = moments(p, e)
      if (out) { m.at.forEach(x => outAt.add(x)); m.days.forEach(x => outDays.add(x)) }
      else extra.push(...m.at, ...[...m.days].map(d => toMoment(d + e.start.wall % DAY, e.zone)))
    }
    for (const c of byUid.get(e.uid) ?? []) { const m = moments(c.replaces!, e); m.at.forEach(x => outAt.add(x)); m.days.forEach(x => outDays.add(x)) }
    for (const w of walls) {
      const at = toMoment(w, e.zone)
      if (!outAt.has(at) && !outDays.has(w - w % DAY)) put(e, at)
    }
    for (const at of extra) if (!outAt.has(at)) put(e, at)
  }

  const entries = [...found.values()].map(({ seq: _seq, ...e }) => e).sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.title.localeCompare(b.title))
  return { ok: true, entries, allDay, cancelled, onceOnly, unreadable, timetableFile }
}

function zoneRule(part: Prop[]): Rule | null {
  const one = (n: string) => part.find(p => p.name === n)?.value ?? ''
  const start = parseWhen(one('DTSTART')), o = /^([+-])(\d{2})(\d{2})/.exec(one('TZOFFSETTO').trim())
  if (!start || !o) return null
  const r = pairs(one('RRULE')), by = /^([-+]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(r.BYDAY ?? '')
  const until = r.UNTIL ? parseWhen(r.UNTIL) : null
  return {
    start: start.wall, offset: (o[1] === '-' ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3])) * MIN,
    month: Number(r.BYMONTH) || 0, day: by ? WD.indexOf(by[2]) : 0, nth: by ? Number(by[1] ?? 1) : 0,
    repeats: r.FREQ === 'YEARLY' && !!by && !!Number(r.BYMONTH), until: until ? until.wall + (until.dateOnly ? DAY : 0) : Infinity,
  }
}

// ── Choosing what to keep ────────────────────────────────────────────────────

export interface ClassGroup { key: string; title: string; when: string; count: number; looksLikeClass: boolean; entries: ReadEntry[] }

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/**
 * One line per class name: "Memory (Lecture)", "Mondays 10:00, Thursdays 14:00".
 * In a personal calendar only something that repeats AND is named like a class
 * counts as one, so "Lab results, GP" is never ticked for the student.
 */
export function groupClasses(entries: ReadEntry[], timetableFile = false): ClassGroup[] {
  const by = new Map<string, ReadEntry[]>()
  for (const e of entries) { const k = e.title.toLowerCase(); const g = by.get(k); if (g) g.push(e); else by.set(k, [e]) }
  return [...by].map(([key, list]) => {
    const slots = new Map<string, number>()
    for (const e of list) { const s = `${new Date(e.starts_at).toLocaleDateString('en-GB', { weekday: 'long' })}s ${clock(e.starts_at)}`; slots.set(s, (slots.get(s) ?? 0) + 1) }
    const usual = [...slots].sort((a, b) => b[1] - a[1])
    const when = list.length === 1
      ? `${new Date(list[0].starts_at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ${clock(list[0].starts_at)}`
      : usual.slice(0, 2).map(s => s[0]).join(', ') + (usual.length > 2 ? ' and other times' : '')
    return { key, title: list[0].title, when, count: list.length, looksLikeClass: list.some(e => e.looksLikeClass) && (timetableFile || list.length > 1), entries: list }
  }).sort((a, b) => Number(b.looksLikeClass) - Number(a.looksLikeClass) || b.count - a.count || a.title.localeCompare(b.title))
}

/** What will be saved: the soonest first, up to the room left. */
export function toSave(groups: ClassGroup[], picked: Set<string>, room = MAX_ENTRIES): { entries: NewEntry[]; left: number } {
  const all = groups.filter(g => picked.has(g.key)).flatMap(g => g.entries).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  return { entries: all.slice(0, Math.max(0, room)).map(({ looksLikeClass: _l, ...e }) => e), left: Math.max(0, all.length - room) }
}

/** Saved dates of a class in the file that the file no longer has: it moved or was called off. */
export function outdated(saved: ClassEntry[], incoming: NewEntry[], now: number): ClassEntry[] {
  const uids = new Set(incoming.map(e => e.uid)), kept = new Set(incoming.map(e => `${e.uid}|${Date.parse(e.starts_at)}`))
  return saved.filter(s => uids.has(s.uid) && Date.parse(s.starts_at) > now && !kept.has(`${s.uid}|${Date.parse(s.starts_at)}`))
}

/** A class added by hand. Built from local dates, so it keeps its time when the clocks change. */
export function byHand(c: { title: string; room: string; date: string; start: string; end: string; until: string | null }, uid: string): NewEntry[] {
  const [y, m, d] = c.date.split('-').map(Number), [h, mi] = c.start.split(':').map(Number), [eh, em] = c.end.split(':').map(Number)
  const title = oneLine(c.title).slice(0, 200)
  if (!title || [y, m, d, h, mi, eh, em].some(n => !Number.isFinite(n)) || eh * 60 + em <= h * 60 + mi) return []
  const limit = new Date(y, m - 1 + MONTHS_AHEAD, d, 23, 59)
  const u = c.until ? c.until.split('-').map(Number) : null
  const last = u ? new Date(Math.min(new Date(u[0], u[1] - 1, u[2], 23, 59).getTime(), limit.getTime())) : null
  const out: NewEntry[] = []
  for (let i = 0; ; i++) {
    const s = new Date(y, m - 1, d + i * 7, h, mi)
    if (i > 0 && (!last || s > last)) break
    out.push({ uid, title, module: moduleOf(title), location: oneLine(c.room).slice(0, 200) || null, starts_at: s.toISOString(), ends_at: new Date(y, m - 1, d + i * 7, eh, em).toISOString() })
  }
  return out
}
