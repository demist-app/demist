// Online lectures that pause and rewind (video_mode).
//
// About 4 in 10 recordings are computer sound: a recorded lecture played in a
// tab, or anywhere on a Windows PC. Two things happen to those that never
// happen in a room. The video is paused, and it is rewound, which writes the
// same minute down twice and makes notes and words from it twice.
//
// Nothing here ever holds back sound. Pausing is only a message: a paused
// video already costs nothing, because silent chunks are dropped before any
// request (processChunk, desktop/native/pcm-segmenter.js), and a mistake here
// must never lose a word.
//
// Pure, no React: tested in scripts/test-video-mode.ts.

// ── Pausing ──────────────────────────────────────────────────────────────────

// Loudest sample in a quarter of a second. A paused player sends exact zeros;
// a lecturer thinking still has the room behind them, well above this.
const SOUND_PEAK = 0.003
// Long enough that a breath, a slide change or a recording with its background
// noise removed does not flash the message.
export const PAUSE_AFTER_MS = 8_000

export class PauseWatcher {
  private lastSound = 0
  private before = false
  private heard = false
  paused = false
  // Every pause, for the end-of-lecture count.
  pauses = 0

  /** One loudness reading (the level worklet sends four a second). True when `paused` changed. */
  level(peak: number, now: number): boolean {
    const sound = peak >= SOUND_PEAK
    // Coming back needs two readings running, so a single click or chime does not count.
    if (sound && (!this.paused || this.before)) { this.lastSound = now; this.heard = true }
    this.before = sound
    return this.tick(now)
  }

  /** Call about once a second as well: some browsers send no readings at all while a tab is silent. */
  tick(now: number): boolean {
    // Before anything has played there is nothing to be paused.
    const next = this.heard && now - this.lastSound >= PAUSE_AFTER_MS
    if (next === this.paused) return false
    this.paused = next
    if (next) this.pauses++
    return true
  }
}

// ── Rewinding ────────────────────────────────────────────────────────────────

// How far back to look: about twenty minutes of speech.
const LOOK_BACK = 3000
// Fewer matching words than this say nothing: lecturers have stock phrases.
const MIN_RUN = 10
// This many in the same order is a recording playing again whatever else is
// true. About 16 seconds of speech; people do not repeat that word for word.
const SURE_RUN = 40
// Share of words that must agree. The same sound cut in different places comes
// back with a few words heard differently.
const MIN_AGREE = 0.8

interface Word { raw: string; key: string; stop: boolean }
const split = (text: string): Word[] => text.split(/\s+/).filter(Boolean).map(raw => ({
  raw, key: raw.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ''), stop: /[.!?。！？]["'”’)]*$/.test(raw),
})).filter(w => w.key)

// Words longer than four letters may differ by one, so "ventricle" matches "ventricles".
function alike(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false
  // Numbers must be exact, and most words part ways at once: only one edit is allowed.
  if (a[0] !== b[0] && a[1] !== b[1] && a[0] !== b[1] && a[1] !== b[0]) return false
  if (/\d/.test(a)) return false
  let i = 0, j = 0, edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++edits > 1) return false
    if (a.length >= b.length) i++
    if (b.length >= a.length) j++
  }
  return edits + (a.length - i) + (b.length - j) <= 1
}

export interface Overlap { from: number; to: number; oldFrom: number; oldTo: number; matched: number }

/** The longest stretch of `now` that also appears, in order, in `old`, allowing
 *  for misheard words. Positions count words; `to` and `oldTo` are exclusive. */
function align(old: Word[], now: Word[], lo: number, hi: number): Overlap | null {
  interface Cell { score: number; from: number; oldFrom: number; matched: number }
  const none: Cell = { score: 0, from: 0, oldFrom: 0, matched: 0 }
  let prev: Cell[] = new Array(now.length + 1).fill(none)
  let best: Overlap | null = null, bestScore = 0
  for (let o = lo; o < hi; o++) {
    const row: Cell[] = new Array(now.length + 1)
    row[0] = none
    for (let n = 0; n < now.length; n++) {
      const diag = prev[n], up = prev[n + 1], left = row[n]
      const hit = alike(old[o].key, now[n].key)
      let c: Cell = none
      if (hit) c = diag.score > 0 ? { ...diag, score: diag.score + 1, matched: diag.matched + 1 } : { score: 1, from: n, oldFrom: o, matched: 1 }
      else {
        const via = diag.score - 1 >= up.score - 1 && diag.score >= left.score ? diag : up.score >= left.score ? up : left
        if (via.score > 1) c = { ...via, score: via.score - 1 }
      }
      row[n + 1] = c
      // Ties go to the most recent place it was said.
      if (hit && c.score >= bestScore) { bestScore = c.score; best = { from: c.from, to: n + 1, oldFrom: c.oldFrom, oldTo: o + 1, matched: c.matched } }
    }
    prev = row
  }
  return best
}

const agreement = (r: Overlap) => r.matched / Math.max(r.to - r.from, r.oldTo - r.oldFrom)
const raw = (w: Word[]) => w.map(x => x.raw).join(' ')

/**
 * Drops what a rewind plays again. Give it every piece of transcript in order;
 * it gives back the part that is new, or '' when all of it was heard before.
 *
 * How it tells a rewind from a lecturer repeating themselves, which must stay:
 * a rewind starts wherever the button landed, usually mid-sentence, and then
 * runs on without a break through everything that followed. A person repeats a
 * whole sentence, or part of one, and then says something else. So a repeat
 * that starts where a sentence started, or that wanders off before the piece
 * ends, is kept until it is too long (SURE_RUN) to be a person. Keeping a
 * doubled line is a small annoyance; losing a real one is not.
 */
export class RewindFilter {
  private heard: Word[] = []
  // Pieces shown but not yet believed to be new: they may be the start of a replay.
  private unsure: Word[] = []
  private unsureRun = 0
  private expect: number | null = null
  // Where the replay has got to in `heard`, or null when nothing is replaying.
  private at: number | null = null
  dropped = 0

  next(text: string): string {
    const now = split(text)
    if (!now.length) return text
    this.trim()
    return this.at !== null ? this.follow(text, now) : this.search(text, now)
  }

  private follow(text: string, now: Word[]): string {
    const at = this.at!, end = this.heard.length
    const r = align(this.heard, now, Math.max(0, at - 15), Math.min(end, at + Math.ceil(now.length * 1.5) + 15))
    const near = r && r.matched >= Math.min(4, now.length) && agreement(r) >= 0.6
      && (r.to - r.from >= now.length * 0.5 || r.oldTo >= end - 2)
    if (!near) {
      // One badly heard piece in the middle of a replay is let through, and the
      // place is kept. A second means the video has moved on.
      if (!this.unsure.length) { this.unsure = now; this.at = Math.min(end, at + now.length); return text }
      this.at = null
      this.settle()
      return this.search(text, now)
    }
    this.unsure = []
    return this.cut(text, now, { ...r, from: r.from <= 4 ? 0 : r.from })
  }

  private search(text: string, now: Word[]): string {
    const end = this.heard.length
    const r = align(this.heard, now, Math.max(0, end - LOOK_BACK), end)
    if (r && r.matched >= Math.min(MIN_RUN, Math.max(6, now.length - 2)) && agreement(r) >= MIN_AGREE) {
      const toEnd = r.to >= now.length - 2, toFrontier = r.oldTo >= end - 1
      const runsOn = toEnd || toFrontier
      const continues = this.expect !== null && Math.abs(r.oldFrom - this.expect) <= 5 && r.from <= 2
      const run = (continues ? this.unsureRun : 0) + r.matched
      const old = this.heard
      // "The test is a duty of care owed to... A duty of care owed to...": dictated
      // twice, the second time without its opening words.
      const reach = toFrontier && old[end - 1].stop ? 8 : 3
      const sentenceStart = r.oldFrom < reach || old.slice(r.oldFrom - reach, r.oldFrom).some(w => w.stop)
      const sure = runsOn && (run >= SURE_RUN || (!continues && !sentenceStart && r.matched >= MIN_RUN))
      if (sure) {
        // Whatever was let through while unsure is already in `heard`.
        this.unsure = []; this.unsureRun = 0; this.expect = null
        return this.cut(text, now, r)
      }
      if (toEnd) {
        // Could be either. Show it, remember where it would lead.
        if (!continues) this.settle()
        this.unsure.push(...now); this.unsureRun = run; this.expect = r.oldTo
        return text
      }
    }
    this.settle()
    this.heard.push(...now)
    return text
  }
  // What was let through turned out to be new speech after all.
  private settle() {
    if (this.unsure.length) this.heard.push(...this.unsure)
    this.unsure = []; this.unsureRun = 0; this.expect = null
  }

  private cut(text: string, now: Word[], r: Overlap): string {
    const end = this.heard.length
    let to = r.to
    if (r.oldTo >= end - 2) {
      // Caught up with where the student left off: the rest is new. A last word
      // or two that were cut off or misheard the first time belong to the old text.
      to = Math.min(now.length, to + (end - r.oldTo))
      this.at = null
    } else {
      if (to >= now.length - 2) to = now.length
      this.at = r.oldTo + (now.length - to > 0 ? 0 : now.length - r.to)
    }
    const head = r.from <= 2 ? [] : now.slice(0, r.from)
    const tail = now.slice(to)
    this.dropped += now.length - head.length - tail.length
    this.heard.push(...(this.at === null ? [...head, ...tail] : []))
    if (this.at !== null && head.length) {
      // The words said just before the jump sit at the end of what was heard.
      this.heard.push(...head)
    }
    if (!head.length && !tail.length) return ''
    return head.length + tail.length === now.length ? text : [raw(head), raw(tail)].filter(Boolean).join(' ')
  }

  private trim() {
    const over = this.heard.length - LOOK_BACK * 2
    if (over < 500) return
    this.heard.splice(0, over)
    if (this.at !== null) this.at = Math.max(0, this.at - over)
    if (this.expect !== null) this.expect = Math.max(0, this.expect - over)
  }
}
