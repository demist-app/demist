// What the microphone heard during a recording, for two jobs:
// 1. The recording's report (recording_stopped): the room's level spread, so
//    "halfway up a lecture hall" can be seen in data rather than guessed.
// 2. The far-away tip: words are coming slowly while someone is clearly
//    talking, quietly. Shown once per recording.
//
// Levels arrive as 0..1 = (dBFS + 60) / 60 from both engines (the native
// module and expo-speech-recognition's volume event map the same way), always
// measured BEFORE the auto gain, so they describe the room.
//
// WHY (2026-12-02): a student halfway up a hall got 38 words a minute on
// iOS 18, about a quarter of the lecture, and nothing told them why or what
// to try. The thresholds below are first guesses; tune them on the level_*
// and wpm fields of recording_stopped.

export const QUIET = {
  windowMs: 90_000,       // judged over the last 90 seconds
  minRecordMs: 90_000,    // never in the first 90 seconds
  maxWordsInWindow: 60,   // fewer than 40 words a minute
  minSpreadDb: 10,        // loud end at least 10 dB above the quiet end: someone is talking
  maxLoudDb: -30,         // and the loud end is still quiet (close speech peaks well above this)
  minSamples: 100,        // about 25 s of level readings in the window
}

export interface MicReport { p10: number | null; p50: number | null; p90: number | null; samples: number }

const toDb = (level: number) => Math.round(Math.max(0, Math.min(1, level)) * 60 - 60)

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]
}

export class MicMeter {
  private hist = new Array<number>(61).fill(0)   // whole recording, dBFS -60..0
  private recent: { t: number; db: number }[] = []
  private words: { t: number; n: number }[] = []

  addLevel(level: number, t: number) {
    if (!Number.isFinite(level)) return
    const db = toDb(level)
    this.hist[db + 60]++
    this.recent.push({ t, db })
    while (this.recent.length && t - this.recent[0].t > QUIET.windowMs) this.recent.shift()
  }

  /** The transcript's word count at time t. */
  addWords(n: number, t: number) {
    this.words.push({ t, n })
    // Keep one reading at or before the window start, as the baseline.
    while (this.words.length > 1 && t - this.words[1].t >= QUIET.windowMs) this.words.shift()
  }

  report(): MicReport {
    const samples = this.hist.reduce((a, b) => a + b, 0)
    if (!samples) return { p10: null, p50: null, p90: null, samples: 0 }
    const at = (p: number) => {
      let seen = 0
      for (let i = 0; i < this.hist.length; i++) { seen += this.hist[i]; if (seen > samples * p) return i - 60 }
      return 0
    }
    return { p10: at(0.1), p50: at(0.5), p90: at(0.9), samples }
  }

  /** Someone is talking, quietly, and few words are coming through. */
  soundsFarAway(t: number, startedAt: number): boolean {
    if (t - startedAt < QUIET.minRecordMs) return false
    if (this.recent.length < QUIET.minSamples || this.words.length < 2) return false
    const base = this.words[0], last = this.words[this.words.length - 1]
    if (last.t - base.t < QUIET.windowMs * 0.8) return false
    if (last.n - base.n >= QUIET.maxWordsInWindow) return false
    const sorted = this.recent.map(r => r.db).sort((a, b) => a - b)
    const loud = percentile(sorted, 0.9), quiet = percentile(sorted, 0.1)
    return loud - quiet >= QUIET.minSpreadDb && loud <= QUIET.maxLoudDb
  }
}
