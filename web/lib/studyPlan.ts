'use client'

// Reading and saving classes and deadlines (migration 049). Every row is the
// student's own (RLS). What they contain never reaches analytics: only the
// error code goes, because a database message can quote the row.
import { createClient } from '@/lib/supabase'
import { reportWriteFailure } from '@/lib/analytics'
import { readAll } from '@/lib/readAll'
import { setClasses, type ClassEntry } from '@/lib/classNow'
import { outdated, type NewEntry } from '@/lib/timetable'
import type { Deadline } from '@/lib/deadlines'

const report = (op: string, error: { code?: string | null } | null) =>
  reportWriteFailure(op, error ? { code: error.code ?? 'unknown', message: null } : null)

const CLASS_COLS = 'id, uid, title, module, location, starts_at, ends_at'
const BATCH = 200

/** From a week back, soonest first; null when it could not be read. Also tells the recorder. */
export async function loadClasses(): Promise<ClassEntry[] | null> {
  const from = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const list = await readAll<ClassEntry>((a, b) =>
    createClient().from('timetable_entries').select(CLASS_COLS).gte('starts_at', from).order('starts_at').order('id').range(a, b))
  if (list) setClasses(list)
  return list
}

/**
 * Saved in batches, each safe to send again: the same class at the same time
 * is changed, not doubled. Old times are taken away only once every new one is
 * in, so a dropped connection can never leave less than there was.
 *
 * replacing: what is saved now, when the entries are a whole calendar file.
 * Left out when adding or putting back single classes, where a date that is
 * missing from the entries has not been called off.
 */
export async function saveClasses(entries: NewEntry[], { replacing = [], progress }: { replacing?: ClassEntry[]; progress?: (done: number) => void } = {}): Promise<boolean> {
  const sb = createClient()
  for (let i = 0; i < entries.length; i += BATCH) {
    const { error } = await sb.from('timetable_entries').upsert(entries.slice(i, i + BATCH), { onConflict: 'user_id,uid,starts_at' })
    if (report('timetable.save', error)) return false
    progress?.(Math.min(entries.length, i + BATCH))
  }
  return removeClasses(outdated(replacing, entries, Date.now()).map(c => c.id))
}

export async function removeClasses(ids: string[]): Promise<boolean> {
  const sb = createClient()
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await sb.from('timetable_entries').delete().in('id', ids.slice(i, i + 100))
    if (report('timetable.remove', error)) return false
  }
  return true
}

const DATE_COLS = 'id, session_id, key, title, quote, module, due_on, status'

/** Answered ones too: they stop the same sentence being offered again. */
export function loadDeadlines(): Promise<Deadline[] | null> {
  return readAll<Deadline>((a, b) => createClient().from('deadlines').select(DATE_COLS).order('created_at').order('id').range(a, b))
}

export async function addDeadline(row: Partial<Deadline> & { title: string }): Promise<Deadline | null> {
  const sb = createClient()
  const { data, error } = await sb.from('deadlines').insert(row).select(DATE_COLS).single()
  if (!error) return data as Deadline
  // Already answered in another tab or on another device: that answer stands.
  if (error.code === '23505' && row.key) {
    const { data: there } = await sb.from('deadlines').select(DATE_COLS).eq('key', row.key).maybeSingle()
    if (there) return there as Deadline
  }
  report('deadlines.add', error)
  return null
}

export async function changeDeadline(id: string, patch: Partial<Pick<Deadline, 'title' | 'due_on' | 'status'>>): Promise<boolean> {
  const { error } = await createClient().from('deadlines').update(patch).eq('id', id)
  return !report('deadlines.change', error)
}

export async function removeDeadline(id: string): Promise<boolean> {
  const { error } = await createClient().from('deadlines').delete().eq('id', id)
  return !report('deadlines.remove', error)
}

// ── Kept on this device only ─────────────────────────────────────────────────
// Which lectures were opened and which cards were put away. Losing it costs one
// extra suggestion, so it is not worth a table.

const OPENED = 'demist_opened_lectures', PUT_AWAY = 'demist_home_put_away'
function read(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] }
}
function add(key: string, v: string) {
  try { localStorage.setItem(key, JSON.stringify([v, ...read(key).filter(x => x !== v)].slice(0, 100))) } catch { /* offered once more next time */ }
}
export const openedLectures = () => new Set(read(OPENED))
export const markOpened = (sessionId: string) => add(OPENED, sessionId)
export const putAwayCards = () => new Set(read(PUT_AWAY))
export const putAway = (card: string) => add(PUT_AWAY, card)
