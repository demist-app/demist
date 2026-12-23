// Study groups: the shapes the server sends, and the rules that need no
// network (tested in scripts/test-groups.mjs through the server).
import type { NotesSection } from './lectureNotes'
import type { SheetSection } from './classSheet'

export const GROUP_NAME_MAX = 80
export const SHOWN_NAME_MAX = 40
export const TYPED_MAX = 12_000
export const GROUP_MEMBERS_MAX = 30

export interface GroupCard { id: string; name: string; members: number; lectures: number; latest: string | null; fresh: number }
export interface GroupLecture { id: string; title: string; heldAt: string; people: number; mine: boolean; fresh: boolean; locked: boolean }
export interface GroupMember { id: string; name: string | null; owner: boolean; me: boolean }
export interface GroupView {
  id: string; name: string; inviteCode: string; refCode: string | null; owner: boolean; agreed: boolean
  shownName: string | null; members: GroupMember[]; lectures: GroupLecture[]; historyDays: number | null
}
export interface ClassWord { term: string; definition: string }
export interface SheetView {
  id: string; groupId: string; groupName: string; title: string; heldAt: string; locked: boolean
  people: number; names: string[]; mine: 'demist' | 'typed' | null
  sections: SheetSection[]; reminders: string[]; words: ClassWord[]
  // True when the notes have changed since they were last combined.
  stale: boolean
}

// Notes someone typed or pasted. A line with a bullet or a full sentence is a
// point; a short line without either starts a new section.
export function parseTyped(raw: string): NotesSection[] {
  const out: NotesSection[] = []
  let cur: NotesSection = { heading: '', points: [] }
  const push = () => { if (cur.points.length) out.push(cur) }
  for (const line of raw.slice(0, TYPED_MAX).split(/\r?\n/)) {
    const bullet = /^\s*(?:[-•*–·]|\d{1,2}[.)])\s+/.test(line)
    const t = line.replace(/^\s*(?:[-•*–·]|#{1,4}|\d{1,2}[.)])\s+/, '').replace(/\s+/g, ' ').trim()
    if (!t) continue
    const heading = !bullet && t.length <= 60 && !/[.!?;,]$/.test(t)
    if (heading) { push(); cur = { heading: t.replace(/:$/, ''), points: [] }; continue }
    // A pasted paragraph becomes sentences, so points can be compared.
    const parts = t.length > 300 ? (t.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [t]) : [t]
    for (const p of parts) { const s = p.trim().slice(0, 600); if (s.length >= 3 && !cur.points.includes(s)) cur.points.push(s) }
  }
  push()
  // Nothing but short lines: they were points after all.
  if (!out.length) {
    const points = raw.slice(0, TYPED_MAX).split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length >= 3).slice(0, 200)
    if (points.length) out.push({ heading: '', points })
  }
  return out
}

export const inviteUrl = (code: string, ref: string | null) => `https://www.demist.app/g/${code}${ref ? `?from=${ref}` : ''}`

const PENDING = 'demist_pending_group'
export function rememberGroup(code: string) { try { localStorage.setItem(PENDING, code) } catch {} }
export function pendingGroup(): string | null { try { return localStorage.getItem(PENDING) } catch { return null } }
export function forgetGroup() { try { localStorage.removeItem(PENDING) } catch {} }

/** One call for every change. Resolves with an error code rather than throwing. */
export async function groupAction<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch('/api/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) })
    const j = await res.json().catch(() => null)
    return res.ok && j ? { data: j as T, error: null } : { data: null, error: String(j?.error ?? 'failed') }
  } catch { return { data: null, error: 'offline' } }
}

export async function groupRead<T>(query: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch(`/api/groups?${query}`, { cache: 'no-store' })
    const j = await res.json().catch(() => null)
    return res.ok && j ? { data: j as T, error: null } : { data: null, error: String(j?.error ?? 'failed') }
  } catch { return { data: null, error: 'offline' } }
}

export const GROUP_ERRORS: Record<string, string> = {
  offline: 'You seem to be offline. Check your connection and try again.',
  not_found: 'This group is not here any more, or you are not in it.',
  too_many: 'You are in 20 groups already. Leave one to make room.',
  full: `This group is full. Groups hold ${GROUP_MEMBERS_MAX} people.`,
  unknown: 'This invite link does not work. Ask your classmate for a new one.',
  no_notes: 'Make the notes for this lecture first, then add them.',
  nothing_left: 'Everything is hidden, so there is nothing to add.',
  rate_limited: 'That is a lot in a short time. Try again in a little while.',
}
export const groupError = (code: string) => GROUP_ERRORS[code] ?? 'That did not work. Try again.'
