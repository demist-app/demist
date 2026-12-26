// GENERATED from web/lib/noteSource.ts by scripts/sync-shared.mjs. Do not edit here.
// From a point in the notes to where the lecturer said it. No model: the
// stretch of the transcript that shares the most, and the rarest, words with
// the point. Pure, tested by scripts/test-note-source.ts.
//
// Sending a student to the wrong place is worse than saying we could not find
// it, so anything short of a clear match is null.
import { numbersIn, sentencesOf } from './lectureNotes'

export interface NoteSource { before: string; said: string; after: string }

const COMMON = new Set('that this with from they them their there these those then than when what which where while have has had been being were will would could should about into over also just very because some such more most other only does your you and are for the was not but can its his her our out all any how who why did get got one two'.split(' '))
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// The words that carry meaning, cut short so "stores" meets "storing", and
// every number, in digits however it was said.
function keys(text: string): Set<string> {
  const out = new Set<string>()
  for (const w of fold(text).split(/[^\p{L}\p{M}]+/u)) {
    // Chinese and Japanese are written without spaces: pairs of characters.
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(w)) { for (let i = 0; i + 1 < w.length; i++) out.add(w.slice(i, i + 2)); continue }
    if (w.length < 3 || COMMON.has(w)) continue
    out.add(w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, '').slice(0, 6) : w)
  }
  for (const n of numbersIn(text)) out.add(`#${n}`)
  return out
}

// Sentences, with a decimal point not taken for the end of one, and speech
// with no punctuation at all cut into readable lengths.
const LONG = 45
function pieces(transcript: string): string[] {
  const out: string[] = []
  for (const s of sentencesOf(transcript)) {
    const last = out[out.length - 1]
    if (last && /\d\.$/.test(last) && /^\d/.test(s)) { out[out.length - 1] = last + s; continue }
    const words = s.split(/\s+/)
    if (words.length <= LONG) { out.push(s); continue }
    const parts = Math.ceil(words.length / 30), size = Math.ceil(words.length / parts)
    for (let i = 0; i < words.length; i += size) out.push(words.slice(i, i + size).join(' '))
  }
  return out
}

const NEEDED = 0.55       // share of the point's meaning found in one place
const LONGER = 0.05       // a longer stretch has to earn each extra sentence

/** Reads the transcript once; the function it returns is cheap to call. */
export function makeSourceFinder(transcript: string): (point: string) => NoteSource | null {
  const said = pieces(transcript)
  const has = said.map(keys)
  const seenIn = new Map<string, number>()
  for (const set of has) for (const k of set) seenIn.set(k, (seenIn.get(k) ?? 0) + 1)
  const weight = (k: string) => Math.log(1 + said.length / (seenIn.get(k) ?? 0.5))

  return point => {
    const want = [...keys(point)].map(k => [k, weight(k)] as const)
    const total = want.reduce((n, [, w]) => n + w, 0)
    if (want.length < 3) return null      // "Memory is important" was said everywhere
    let best = { score: 0, at: 0, n: 1, found: 0 }
    for (let at = 0; at < said.length; at++) {
      for (let n = 1; n <= 3 && at + n <= said.length; n++) {
        let sum = 0, found = 0
        for (const [k, w] of want) for (let i = at; i < at + n; i++) if (has[i].has(k)) { sum += w; found++; break }
        const score = sum / total - (n - 1) * LONGER
        if (score > best.score) best = { score, at, n, found }
      }
    }
    if (best.score < NEEDED || best.found < 3) return null
    const { at, n } = best
    return { before: said[at - 1] ?? '', said: said.slice(at, at + n).join(' '), after: said[at + n] ?? '' }
  }
}
