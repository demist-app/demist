// GENERATED from web/lib/noteEdits.ts by scripts/sync-shared.mjs. Do not edit here.
// A student's own version of a lecture's notes (note_edits, migration 049).
// No React and no network here, so scripts/test-note-edits.ts can run the
// hard cases: saving fails, the tab closes mid-word, two tabs are open.
//
// The version starts as a copy of the notes as shown and is never checked
// against the transcript again (groundedNotes): a student may write what the
// lecturer did not say, and losing their line would be worse than any mistake
// in it. sessions.summary is never touched, so the original can come back.
import type { NotesSection } from './lectureNotes'

export interface EditDoc { v: 1; sections: NotesSection[] }
export interface EditRow { doc: unknown; updated_at: string }
/** clash: the row is not the one we last saw, so nothing was written. */
export type WriteResult = 'ok' | 'clash' | 'failed' | 'too_long'
export interface EditBackend {
  read(): Promise<{ row: EditRow | null; failed: boolean }>
  insert(doc: EditDoc, stamp: string): Promise<WriteResult>
  update(doc: EditDoc, stamp: string, base: string): Promise<WriteResult>
  remove(base: string): Promise<WriteResult>
}
export interface DraftStore { get(): string | null; set(v: string): boolean; clear(): void }

export type SaveStatus = 'idle' | 'unsaved' | 'saving' | 'saved' | 'failed' | 'too_long' | 'conflict'
export interface EditState {
  phase: 'loading' | 'ready' | 'failed'
  sections: NotesSection[] | null      // null: no changes, show the original
  status: SaveStatus
  theirs: NotesSection[] | null        // in a conflict: the other version (null: the original)
  kept: boolean                        // unsaved typing is also held on this device
  version: number                      // goes up when the text changed from outside the editor
}

// The column holds 400,000 bytes, and Postgres writes a space after each comma.
const MAX_BYTES = 380_000

// Postgres refuses half an emoji and control characters inside JSON.
const clean = (s: string) => s
  .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()

/** What is kept: blank lines gone, a heading alone allowed. */
export function tidy(sections: NotesSection[]): NotesSection[] {
  return sections
    .map(s => ({ heading: clean(s.heading), points: s.points.map(clean).filter(Boolean) }))
    .filter(s => s.heading || s.points.length)
}

/** A stored version, or null when it cannot be read. An empty one is []. */
export function readEdit(doc: unknown): NotesSection[] | null {
  const d = doc as { v?: unknown; sections?: unknown } | null
  if (!d || d.v !== 1 || !Array.isArray(d.sections)) return null
  return tidy((d.sections as { heading?: unknown; points?: unknown }[]).map(s => ({
    heading: typeof s?.heading === 'string' ? s.heading : '',
    points: Array.isArray(s?.points) ? s.points.filter((p): p is string => typeof p === 'string') : [],
  })))
}

export const sameNotes = (a: NotesSection[] | null, b: NotesSection[] | null) =>
  a === b || (!!a && !!b && JSON.stringify(a.map(s => [s.heading, s.points])) === JSON.stringify(b.map(s => [s.heading, s.points])))

// Postgres keeps microseconds and spells a moment its own way ("+00:00", no
// trailing zeros).
const moment = (t: string) => `${Date.parse(t)}.${(t.match(/\.\d{3}(\d*)/)?.[1] ?? '').replace(/0+$/, '')}`
export const sameTime = (a: string | null, b: string | null) => a === b || (!!a && !!b && moment(a) === moment(b))

interface Draft { sections: NotesSection[]; base: string | null; stamps: string[] }

export interface NoteEditStore {
  state(): EditState
  subscribe(fn: () => void): () => void
  load(): Promise<void>
  refresh(): Promise<void>
  change(sections: NotesSection[], original: NotesSection[]): void
  flush(): Promise<boolean>
  revert(): Promise<boolean>
  settle(keep: 'mine' | 'theirs'): Promise<void>
}

export function noteEditStore(db: EditBackend, drafts: DraftStore, opts: { waitMs?: number; retryMs?: number } = {}): NoteEditStore {
  const { waitMs = 800, retryMs = 10_000 } = opts
  let s: EditState = { phase: 'loading', sections: null, status: 'idle', theirs: null, kept: false, version: 0 }
  let base: string | null = null                  // updated_at of the row our text builds on
  let theirBase: string | null = null
  let lastSaved: NotesSection[] | null = null
  // Times we have written but not heard back about. A row carrying one of
  // these is ours, not another tab's: the answer was lost, not the save.
  let stamps: string[] = []
  let lastStamp = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let running: Promise<void> | null = null
  let loading: Promise<void> | null = null
  const subs = new Set<() => void>()

  const state = () => s
  const set = (p: Partial<EditState>) => { s = { ...s, ...p }; subs.forEach(f => f()) }
  const dirty = () => s.status === 'unsaved' || s.status === 'saving' || s.status === 'failed' || s.status === 'too_long'
  const stop = () => { if (timer) clearTimeout(timer); timer = null }
  const later = (ms: number) => { stop(); timer = setTimeout(() => { timer = null; void save() }, ms) }
  const ours = (at: string) => stamps.some(x => sameTime(x, at))
  const hold = () => drafts.set(JSON.stringify({ sections: tidy(s.sections ?? []), base, stamps } satisfies Draft))
  // The last three digits are chance, so two tabs saving in the same
  // millisecond are not taken for one (scripts/test-note-edits.ts caught it).
  const nextStamp = () => { lastStamp = Math.max(Date.now(), lastStamp + 1); return new Date(lastStamp).toISOString().replace('Z', `${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}Z`) }
  const conflict = (row: EditRow | null) => {
    stop()
    theirBase = row?.updated_at ?? null
    set({ status: 'conflict', theirs: row ? readEdit(row.doc) : null })
  }

  function load(): Promise<void> {
    loading ??= (async () => {
      set({ phase: 'loading' })
      const { row, failed } = await db.read()
      if (failed) { set({ phase: 'failed' }); return }
      base = row?.updated_at ?? null
      lastSaved = row ? readEdit(row.doc) : null
      let draft: Draft | null = null
      try {
        const d = JSON.parse(drafts.get() ?? 'null') as Draft | null
        const sections = d && readEdit({ v: 1, sections: d.sections })
        if (d && sections) draft = { sections, base: d.base ?? null, stamps: Array.isArray(d.stamps) ? d.stamps : [] }
      } catch { /* not ours to read: ignored */ }
      if (!draft || sameNotes(draft.sections, lastSaved)) {
        drafts.clear()
        set({ phase: 'ready', sections: lastSaved, status: 'idle', kept: false, version: s.version + 1 })
        return
      }
      // Typing that never reached the database: the tab was closed, or the
      // connection was down.
      stamps = draft.stamps
      set({ phase: 'ready', sections: draft.sections, status: 'unsaved', kept: true, version: s.version + 1 })
      if (sameTime(draft.base, base) || (base && ours(base))) later(0)
      else conflict(row)
    })().finally(() => { loading = null })
    return loading
  }

  // Coming back to a tab that has been out of sight: another may have saved.
  async function refresh() {
    if (s.phase === 'failed') return load()
    if (s.phase !== 'ready' || dirty() || s.status === 'conflict' || running) return
    const was = base
    const { row, failed } = await db.read()
    // On a slow connection the student may have typed and saved while this was
    // on its way. The answer is then older than what they see: ignored.
    if (failed || dirty() || running || state().status === 'conflict' || base !== was || sameTime(row?.updated_at ?? null, base)) return
    base = row?.updated_at ?? null
    lastSaved = row ? readEdit(row.doc) : null
    set({ sections: lastSaved, status: 'idle', version: s.version + 1 })
  }

  function change(sections: NotesSection[], original: NotesSection[]) {
    if (s.phase !== 'ready') return
    if (s.status === 'conflict') { set({ sections }); set({ kept: hold() }); return }
    // Typed and then put back: nothing to save, and no copy made for nothing.
    if (!running && !stamps.length && sameNotes(tidy(sections), lastSaved ?? original)) {
      stop(); drafts.clear()
      set({ sections: lastSaved, status: s.status === 'saved' ? 'saved' : 'idle', kept: false })
      return
    }
    set({ sections, status: 'unsaved' })
    set({ kept: hold() })
    later(waitMs)
  }

  function save(): Promise<void> {
    stop()
    running ??= write().finally(() => { running = null })
    return running
  }

  async function write() {
    let lost = 0
    while (s.phase === 'ready' && dirty()) {
      const doc: EditDoc = { v: 1, sections: tidy(s.sections ?? []) }
      if (new TextEncoder().encode(JSON.stringify(doc)).length > MAX_BYTES) { set({ status: 'too_long' }); return }
      const from = s.sections
      const stamp = nextStamp()
      stamps = [...stamps, stamp].slice(-20)
      set({ status: 'saving', kept: hold() })
      const result = base ? await db.update(doc, stamp, base) : await db.insert(doc, stamp)
      if (result === 'too_long') { set({ status: 'too_long' }); return }
      if (result === 'failed') { set({ status: 'failed' }); later(retryMs); return }
      if (result === 'clash') {
        const { row, failed } = await db.read()
        if (failed) { set({ status: 'failed' }); later(retryMs); return }
        const mine = !!row && (ours(row.updated_at) || sameNotes(readEdit(row.doc), doc.sections))
        // Gone again between the two calls: insert once more, but not forever.
        if (!mine && !(row === null && base === null && lost++ < 2)) { conflict(row); return }
        base = row?.updated_at ?? null
        if (row) lastSaved = readEdit(row.doc)
        if (!row || !sameNotes(lastSaved, doc.sections)) { set({ status: 'unsaved' }); continue }
      } else { base = stamp; lastSaved = doc.sections }
      stamps = []
      if (s.sections === from) { drafts.clear(); set({ status: 'saved', kept: false }) }
      else set({ status: 'unsaved', kept: hold() })     // more was typed meanwhile
    }
  }

  async function flush(): Promise<boolean> {
    if (loading) await loading
    // Twice: a save already under way may finish just before the last letters.
    for (let i = 0; i < 2 && s.phase === 'ready' && dirty(); i++) await save()
    return s.phase === 'ready' && !dirty() && s.status !== 'conflict'
  }

  async function revert(): Promise<boolean> {
    stop()
    if (running) await running
    stop()
    if (base || stamps.length) {
      for (let i = 0; i < 2; i++) {
        const result = base ? await db.remove(base) : 'clash'
        if (result === 'ok') break
        if (result !== 'clash') { if (dirty()) later(retryMs); return false }
        const { row, failed } = await db.read()
        if (failed) { if (dirty()) later(retryMs); return false }
        if (!row) break
        if (!ours(row.updated_at) || i === 1) { conflict(row); return false }
        base = row.updated_at
      }
    }
    base = null; stamps = []; lastSaved = null
    drafts.clear()
    set({ sections: null, status: 'idle', theirs: null, kept: false, version: s.version + 1 })
    return true
  }

  async function settle(keep: 'mine' | 'theirs') {
    if (s.status !== 'conflict') return
    base = theirBase; stamps = []
    if (keep === 'theirs') {
      lastSaved = s.theirs
      drafts.clear()
      set({ sections: s.theirs, status: 'idle', theirs: null, kept: false, version: s.version + 1 })
    } else {
      set({ status: 'unsaved', theirs: null })
      set({ kept: hold() })
      await save()
    }
  }

  return { state, subscribe: fn => { subs.add(fn); return () => { subs.delete(fn) } }, load, refresh, change, flush, revert, settle }
}
