// GENERATED from web/lib/weakSpots.ts by scripts/sync-shared.mjs. Do not edit here.
// What to look at again: words that were hard in flashcards, questions
// answered wrong, and moments marked "I'm lost". Pure, tested in
// scripts/test-weak-spots.ts.

const HOUR = 3_600_000, DAY = 24 * HOUR

export interface Review { term_id: string; grade: number; reviewed_at: string }
export interface Trouble { times: number; last: number }

// Grades: 0 Again, 1 Hard, 2 Good, 3 Easy. A word goes on the list when it is
// Again or Hard. Again brings the card straight back, so the Good that follows
// a minute later proves nothing: only a Good on another day takes it off. Easy
// takes it off at once, and "I've got this now" is saved as an Easy.
const SITTING = HOUR, LATER = 12 * HOUR
export function weakWords(reviews: Review[]): Map<string, Trouble> {
  const out = new Map<string, Trouble>()
  const inOrder = reviews.map(r => ({ ...r, at: Date.parse(r.reviewed_at) })).sort((a, b) => a.at - b.at)
  for (const r of inOrder) {
    const t = out.get(r.term_id)
    if (r.grade <= 1) {
      // Several tries in one sitting are one time.
      if (!t) out.set(r.term_id, { times: 1, last: r.at })
      else { if (r.at - t.last > SITTING) t.times++; t.last = r.at }
    } else if (t && (r.grade >= 3 || r.at - t.last >= LATER)) out.delete(r.term_id)
  }
  return out
}

/** Questions and cards made from the notes. The last answer decides. */
export function weakItem(stats: { seen?: number; right?: number; last?: string } | null, createdAt: string): Trouble | null {
  if (stats?.last !== 'wrong') return null
  return { times: Math.max(1, (stats.seen ?? 1) - (stats.right ?? 0)), last: Date.parse(createdAt) }
}

export interface Mark { id: string; session_id: string; at_ms: number; transcript_offset: number; created_at: string }
export interface Moment extends Trouble { ids: string[]; sessionId: string; atMs: number; offset: number }
// Pressing the button three times in two minutes is one moment.
const SAME_MOMENT = 2 * 60_000
export function moments(marks: Mark[]): Moment[] {
  const out: Moment[] = []
  for (const m of [...marks].sort((a, b) => a.session_id.localeCompare(b.session_id) || a.at_ms - b.at_ms)) {
    const prev = out[out.length - 1]
    const last = Date.parse(m.created_at)
    if (prev && prev.sessionId === m.session_id && m.at_ms - prev.atMs <= SAME_MOMENT) {
      prev.ids.push(m.id); prev.times++; prev.last = Math.max(prev.last, last)
      prev.offset = m.transcript_offset   // the excerpt looks mostly backwards from here
    } else out.push({ ids: [m.id], sessionId: m.session_id, atMs: m.at_ms, offset: m.transcript_offset, times: 1, last })
  }
  return out
}

// The order the page explains: the last two weeks first, and within that what
// came up most often. Without the first part, something hard in October would
// sit above yesterday's lecture for the whole term.
export const RECENT_DAYS = 14
export function inOrder<T extends Trouble>(list: T[], now = Date.now()): T[] {
  const recent = (t: Trouble) => t.last >= now - RECENT_DAYS * DAY ? 1 : 0
  return [...list].sort((a, b) => recent(b) - recent(a) || b.times - a.times || b.last - a.last)
}
