// GENERATED from web/lib/homeCards.ts by scripts/sync-shared.mjs. Do not edit here.
// What Home offers a student who is coming back. Pure, so the choice can be
// tested. Home stays calm by rule: two of these at most, whatever is waiting.
import { classAt, endOf, sameModule, type ClassEntry } from './classNow'
import { groundedNotes, parseNotes, NOTES_MIN_CHARS, type NotesSection } from './lectureNotes'
import { readEdit } from './noteEdits'

const HOUR = 3_600_000, DAY = 24 * HOUR
export const RECAP_AHEAD = 3 * HOUR

export type HomeCard = 'recap' | 'class' | 'dates' | 'pick_up'

/**
 * In order: what is about to happen, then what is due, then what was left.
 * A recap names the class it is for, so the class never needs a second card.
 */
export function chooseCards(have: {
  classIn: number | null       // ms until the next class starts (0 or less: it is on now), null for none within a day
  recap: boolean
  dueIn: number | null         // days until the soonest open deadline, negative when late, null for none
  suggestion: boolean
  pickUp: boolean
}): HomeCard[] {
  const soon = have.classIn != null && have.classIn <= RECAP_AHEAD
  const want: [HomeCard, boolean][] = [
    ['recap', have.recap],
    ['class', soon && !have.recap],
    ['dates', (have.dueIn != null && have.dueIn <= 7) || have.suggestion],
    ['pick_up', have.pickUp],
    ['class', have.classIn != null && !soon && !have.recap],
    ['dates', have.dueIn != null && have.dueIn > 7 && !have.suggestion],
  ]
  return want.filter(w => w[1]).map(w => w[0]).slice(0, 2)
}

/** The class on now (from 15 minutes before), else the next one within a day. */
export function nextClass(list: ClassEntry[], now: number): ClassEntry | null {
  const on = classAt(list, now)
  if (on) return on
  return list.filter(c => Date.parse(c.starts_at) > now && Date.parse(c.starts_at) - now <= DAY && endOf(c) > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0] ?? null
}

// ── Pick up where you left off ───────────────────────────────────────────────

export interface HomeLecture {
  id: string; name: string | null; subject: string | null; started_at: string; ended_at: string | null
  hasNotes: boolean
  chars: number                // length of the transcript
  newWords: number             // explained words never reviewed
}
export type PickUpReason = 'notes' | 'unopened' | 'words'

/** The newest lecture with something left to do, or nothing. */
export function pickUp(lectures: HomeLecture[], opts: { now: number; opened: Set<string>; dismissed: Set<string>; wordsShownElsewhere: boolean }): { lecture: HomeLecture; reason: PickUpReason } | null {
  for (const l of [...lectures].sort((a, b) => b.started_at.localeCompare(a.started_at))) {
    if (opts.dismissed.has(`pick:${l.id}`) || !l.ended_at || opts.now - Date.parse(l.started_at) > 14 * DAY) continue
    const real = l.chars >= NOTES_MIN_CHARS
    if (real && !l.hasNotes) return { lecture: l, reason: 'notes' }
    if (real && !opts.opened.has(l.id)) return { lecture: l, reason: 'unopened' }
    // Home already has a card for flashcards that are due; two would nag.
    if (l.newWords > 0 && !opts.wordsShownElsewhere) return { lecture: l, reason: 'words' }
  }
  return null
}

// ── Two minutes before the next class ────────────────────────────────────────

export interface PastLecture { id: string; name: string | null; subject: string | null; started_at: string; ended_at: string | null }

/** Without a timetable: a module recorded at about this time on this weekday on at least two different weeks. */
export function usualClass(past: PastLecture[], now: number): { module: string; startsAt: number } | null {
  const today = new Date(now)
  const groups: { module: string; at: { day: string; mins: number }[] }[] = []
  for (const l of past) {
    if (!l.subject || now - Date.parse(l.started_at) > 42 * DAY) continue
    // A quick test is not a class.
    if (!l.ended_at || Date.parse(l.ended_at) - Date.parse(l.started_at) < 10 * 60_000) continue
    const d = new Date(l.started_at)
    if (d.getDay() !== today.getDay() || d.toDateString() === today.toDateString()) continue
    const mins = d.getHours() * 60 + d.getMinutes()
    const g = groups.find(x => sameModule(x.module, l.subject) && Math.abs(x.at[0].mins - mins) <= 45)
    const at = { day: d.toDateString(), mins }
    if (g) g.at.push(at); else groups.push({ module: l.subject, at: [at] })
  }
  let best: { module: string; startsAt: number } | null = null
  for (const g of groups) {
    if (new Set(g.at.map(a => a.day)).size < 2) continue
    const mins = g.at.map(a => a.mins).sort((a, b) => a - b)[Math.floor(g.at.length / 2)]
    const startsAt = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, mins).getTime()
    if (startsAt < now || startsAt - now > RECAP_AHEAD) continue
    if (!best || startsAt < best.startsAt) best = { module: g.module, startsAt }
  }
  return best
}

/** The module's lecture before this one, if the plan can still open it. */
export function recapLecture(past: PastLecture[], module: string, now: number, historyDays: number | null): PastLecture | null {
  return past.filter(l => sameModule(l.subject, module) && l.ended_at && Date.parse(l.ended_at) - Date.parse(l.started_at) >= 5 * 60_000 && now - Date.parse(l.started_at) > 2 * HOUR
    && (historyDays == null || now - Date.parse(l.started_at) < historyDays * DAY))
    .sort((a, b) => b.started_at.localeCompare(a.started_at))[0] ?? null
}

/** Headings with the first point of each: the student's own version when they have changed the notes. */
export function recapOf(edited: unknown, summary: string | null, transcript: string | null): NotesSection[] {
  // The student's own lines are theirs, so nothing in them is checked or dropped.
  let sections = readEdit(edited)
  if (!sections) {
    const notes = parseNotes(summary)
    sections = notes ? groundedNotes(notes, transcript) : []
  }
  return sections.map(s => ({ heading: s.heading.trim(), points: s.points.map(p => p.trim()).filter(Boolean).slice(0, 1) })).filter(s => s.points.length).slice(0, 8)
}
