import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { parseNotes, type NotesSection } from '@/lib/lectureNotes'

// Reading a shared notes link (migration 047), once, for the public page and
// for "Save a copy", so the copy can only ever hold what the page shows.
// Server only: it uses the service key.

export const SHARE_ID = /^[A-Za-z0-9_-]{16,40}$/
export interface Shared {
  id: string; title: string; sections: NotesSection[]; reminders: string[]; ref_code: string | null; created_at: string
  // Whose they are. Never sent to a browser.
  user_id: string; session_id: string
}

export async function loadShared(id: string): Promise<{ notes: Shared | null; failed: boolean }> {
  if (!SHARE_ID.test(id)) return { notes: null, failed: false }
  const admin = createAdminClient()
  // Taken down after a report (migration 053): nobody can read it.
  const { data, error } = await admin
    .from('shared_notes').select('id, title, sections, reminders, ref_code, created_at, user_id, session_id').eq('id', id).is('hidden_at', null).maybeSingle()
  if (error) console.error('shared notes:', error.code, error.message)
  if (!data) return { notes: null, failed: !!error }
  const { data: blocked, error: bErr } = await admin.from('sharing_blocks').select('user_id').eq('user_id', data.user_id).maybeSingle()
  if (bErr) console.error('shared notes:', bErr.code, bErr.message)
  if (blocked || bErr) return { notes: null, failed: !!bErr }
  const sections = Array.isArray(data.sections)
    ? (data.sections as unknown[]).flatMap(s => {
        const o = s as { heading?: unknown; points?: unknown }
        const points = Array.isArray(o?.points) ? o.points.filter((p): p is string => typeof p === 'string') : []
        return points.length ? [{ heading: typeof o.heading === 'string' ? o.heading : '', points }] : []
      })
    : []
  const reminders = Array.isArray(data.reminders) ? (data.reminders as unknown[]).filter((r): r is string => typeof r === 'string') : []
  return { notes: { ...(data as Omit<Shared, 'sections' | 'reminders'>), sections, reminders }, failed: false }
}

/** sessions.source of a saved copy: notes with no recording and no transcript behind them. */
export const COPY_SOURCE = 'shared_copy'

/** The same person saving the same link always gets the same lecture id, so a
 *  second press, or two at once, can only ever find the first copy. */
export function copyId(userId: string, shareId: string): string {
  const h = createHash('sha256').update(`shared-copy:${userId}:${shareId}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/**
 * The copy as a lecture stores it. The dates become a section of their own:
 * a lecture normally finds them in its transcript, and a copy has none.
 * `edits` is set only when parseNotes would drop something (it skips very
 * short and very long points, which a student can write by hand).
 */
export function copyOf(n: Pick<Shared, 'sections' | 'reminders'>): { summary: string; edits: { v: 1; sections: NotesSection[] } | null } {
  const sections = [...n.sections, ...(n.reminders.length ? [{ heading: 'Dates and reminders, in the lecturer’s words', points: n.reminders }] : [])]
  const summary = JSON.stringify({ v: 1, by: 'server', sections })
  const count = (s: NotesSection[] | undefined) => (s ?? []).reduce((a, x) => a + x.points.length, 0)
  return { summary, edits: count(parseNotes(summary)?.sections) === count(sections) ? null : { v: 1, sections } }
}
