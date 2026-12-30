// GENERATED from web/lib/groupRules.ts by scripts/sync-shared.mjs. Do not edit here.
// Study groups: the shapes the server sends, and the rules that need no
// network (tested in scripts/test-groups.mjs through the server). Copied to the
// iPhone app (mobile/scripts/sync-shared.mjs), so nothing here may touch the
// browser: that part is in lib/groups.ts.
import type { NotesSection } from './lectureNotes'
import type { SheetSection } from './classSheet'

export const GROUP_NAME_MAX = 80
export const SHOWN_NAME_MAX = 40
export const TYPED_MAX = 12_000
export const GROUP_MEMBERS_MAX = 30
export const POINT_MAX = 600

export interface GroupCard { id: string; name: string; members: number; lectures: number; latest: string | null; fresh: number }
export interface GroupLecture { id: string; title: string; heldAt: string; people: number; mine: boolean; fresh: boolean; locked: boolean }
export interface GroupMember { id: string; name: string | null; owner: boolean; me: boolean }
export interface GroupView {
  id: string; name: string; inviteCode: string; refCode: string | null; owner: boolean; agreed: boolean
  shownName: string | null; members: GroupMember[]; lectures: GroupLecture[]; historyDays: number | null
  asks: LectureAsk[] | null   // null: asking is not available (migration 051)
}
// "Did anyone get this lecture?" Answered by someone adding their notes.
export interface LectureAsk { id: string; title: string; heldOn: string; by: string | null; mine: boolean; answer: { id: string; title: string } | null }
// "Can anyone add more on this?" section: where it belongs now, or null when
// the notes it was about have been taken back.
export interface SectionAsk { id: string; section: number | null; mine: boolean; points: { id: string; text: string; by: string | null; mine: boolean }[] }
export interface ClassWord { term: string; definition: string }
export interface SheetView {
  id: string; groupId: string; groupName: string; title: string; heldAt: string; locked: boolean
  people: number; names: string[]; mine: 'demist' | 'typed' | null
  sections: SheetSection[]; reminders: string[]; words: ClassWord[]
  keys: string[]              // names each section when asking about it
  asks: SectionAsk[] | null
  agreed: boolean; owner: boolean
  // True when the notes have changed since they were last combined.
  stale: boolean
  // People this reader has blocked who added notes here: their notes are left out.
  blocked: number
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

// Sections have no id of their own and move when notes are combined again, so
// a question about one is kept as the points that were in it.
export function sectionRefs(sections: SheetSection[], points: { ref: string; by: string; text: string }[]): string[][] {
  return sections.map(s => {
    const said = new Set<string>()
    for (const p of s.points) for (const t of [p.text, ...p.also, ...p.conflict]) for (const by of p.by) said.add(`${by} ${t}`)
    return points.filter(p => said.has(`${p.by} ${p.text}`)).map(p => p.ref)
  })
}
/** The section that now holds most of those points. */
export function placeAsk(refs: string[][], asked: string[]): number | null {
  const want = new Set(asked)
  let best: number | null = null, most = 0
  refs.forEach((r, i) => { const n = r.filter(x => want.has(x)).length; if (n > most) { most = n; best = i } })
  return best
}

// Which open request a newly added lecture answers. The only one for that
// day, or, if there are several, the one whose name shares the most with it.
// No clear answer means none: the asker can always say it has arrived.
const titleWords = (t: string) => new Set(t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3))
export function askAnswered<T extends { title: string }>(open: T[], title: string): T | null {
  if (open.length <= 1) return open[0] ?? null
  const mine = titleWords(title)
  const scored = open.map(a => ({ a, n: [...titleWords(a.title)].filter(w => mine.has(w)).length })).sort((x, y) => y.n - x.n)
  return scored[0].n > scored[1].n ? scored[0].a : null
}

// An invite pasted into the app: the whole message, the link, or just the code.
export function inviteFrom(pasted: string): { code: string; ref: string | null } | null {
  const link = /\/g\/([A-Za-z0-9_-]{16,40})(?:\?from=([a-z0-9]{6,12}))?/.exec(pasted)
  if (link) return { code: link[1], ref: link[2] ?? null }
  const bare = pasted.trim()
  return /^[A-Za-z0-9_-]{16,40}$/.test(bare) ? { code: bare, ref: null } : null
}
export const inviteText = (name: string) => `Join our ${name} group on Demist. We share lecture notes there, so nobody misses out: `

export const heldOn = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
/** Class notes as plain text, to copy or send. */
export function sheetText(v: SheetView): string {
  const out = [`${v.title} (${heldOn(v.heldAt)})`, `${v.groupName}, notes from ${v.people} ${v.people === 1 ? 'person' : 'people'}`, '']
  if (v.reminders.length) out.push('Dates and reminders, in the lecturer’s words', ...v.reminders.map(r => `- ${r}`), '')
  for (const [i, s] of v.sections.entries()) {
    if (s.heading) out.push(s.heading)
    for (const p of s.points) { out.push(`- ${p.text}`); for (const a of p.also) out.push(`  - ${a}`); for (const c of p.conflict) out.push(`  - Check this. Someone else wrote: ${c}`) }
    for (const a of v.asks ?? []) if (a.section === i) for (const p of a.points) out.push(`- Added: ${p.text}`)
    out.push('')
  }
  if (v.words.length) out.push('Words', ...v.words.map(w => `${w.term}: ${w.definition}`), '')
  out.push('Made from students’ own notes. Check anything important against your course materials.')
  return out.join('\n')
}

export const inviteUrl = (code: string, ref: string | null) => `https://www.demist.app/g/${code}${ref ? `?from=${ref}` : ''}`

export const GROUP_ERRORS: Record<string, string> = {
  offline: 'You seem to be offline. Check your connection and try again.',
  not_found: 'This group is not here any more, or you are not in it.',
  too_many: 'You are in 20 groups already. Leave one to make room.',
  removed: 'We took this down after a report. If you think that is wrong, email hello@demist.app and a person will look at it again.',
  blocked: 'Sharing is switched off for your account after a report. If you think that is wrong, email hello@demist.app and a person will look at it again.',
  too_young: 'Sharing notes and groups are for people aged 16 and over.',
  age_unknown: 'Add your date of birth first. Sharing is for people aged 16 and over.',
  full: `This group is full. Groups hold ${GROUP_MEMBERS_MAX} people.`,
  unknown: 'This invite link does not work. Ask your classmate for a new one.',
  notes_changed: 'Your notes changed since this opened. Close it and open it again to see what would be shared.',
  too_long: 'These notes are too long to add to a group. Shorten them first.',
  no_notes: 'Make the notes for this lecture first, then add them.',
  nothing_left: 'Everything is hidden, so there is nothing to add.',
  asks_full: 'There are a lot of open questions here already. Answer or take back one first.',
  has_answers: 'Someone has answered this, so it stays.',
  rate_limited: 'That is a lot in a short time. Try again in a little while.',
}
export const groupError = (code: string) => GROUP_ERRORS[code] ?? 'That did not work. Try again.'
