// Which lecture is about to lock on the free plan, so a student hears about it
// the day before instead of finding out afterwards. Real lectures only.

const DAY_MS = 86_400_000
const REAL_MS = 5 * 60_000

export interface LockCandidate { id: string; name: string | null; subject: string | null; started_at: string; ended_at: string | null }

/** The lecture that locks soonest in the next 24 hours, or null. */
export function lockingSoon(sessions: LockCandidate[], historyDays: number, now = Date.now()): { id: string; name: string; when: 'today' | 'tomorrow' } | null {
  const due = sessions
    .filter(s => s.ended_at && Date.parse(s.ended_at) - Date.parse(s.started_at) >= REAL_MS)
    .map(s => ({ s, at: Date.parse(s.started_at) + historyDays * DAY_MS }))
    .filter(x => x.at > now && x.at - now <= DAY_MS)
    .sort((a, b) => a.at - b.at)[0]
  if (!due) return null
  return {
    id: due.s.id,
    name: due.s.name?.trim() || (due.s.subject?.trim() ? `Your ${due.s.subject.trim()} lecture` : 'Your last lecture'),
    when: new Date(due.at).toDateString() === new Date(now).toDateString() ? 'today' : 'tomorrow',
  }
}
