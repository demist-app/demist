// Lectures in any language beyond the seven lectureLanguage.ts knows.
//
// WHY (2026-12-15). About one recorder in five lectures in another language,
// and only seven languages were handled. A Greek or Korean lecture was written
// down but never explained, because the word finder reads Latin letters only;
// Polish words were cut at every accented letter ("przekszta").
//
// The language comes from the transcriber, which names the one it heard in
// each chunk. One chunk is not evidence: a distant English voice came back as
// invented Welsh in 9 of 41 chunks, so it takes a clear majority, and text that
// reads as English always wins.
//
// The promise in the privacy policy holds for every language: only a flagged
// word and the one sentence it came from are sent to be explained.

import { detectLectureLanguage, type LectureLanguage } from '@/lib/lectureLanguage'
import type { Candidate } from '@/lib/extractTerms'

const CORE = new Set<string>(['en', 'fr', 'nl', 'de', 'es', 'it', 'pt'])
export const isCoreLanguage = (code: string): code is LectureLanguage => CORE.has(code)

const VOTES_KEPT = 10
const MIN_VOTES = 3
// What the transcriber invents out of distant or muffled English. These always
// need the full count.
const OFTEN_MISHEARD = new Set(['cy', 'la', 'nn', 'mi', 'haw', 'br', 'jw', 'sn', 'yo', 'ln', 'mt', 'fo'])

/** Mostly written in an alphabet English never comes back in. */
function otherAlphabet(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? []
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0
  return letters.length >= 12 && latin < letters.length * 0.4
}

// Alphabets only one lecture language uses, for when the transcriber does not
// name what it heard.
const OWN_ALPHABET: [RegExp, string][] = [
  [/\p{Script=Greek}/gu, 'el'], [/\p{Script=Hangul}/gu, 'ko'], [/[\p{Script=Hiragana}\p{Script=Katakana}]/gu, 'ja'],
  [/\p{Script=Thai}/gu, 'th'], [/\p{Script=Hebrew}/gu, 'he'], [/\p{Script=Georgian}/gu, 'ka'], [/\p{Script=Armenian}/gu, 'hy'],
]
function languageByAlphabet(text: string): string | null {
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  return OWN_ALPHABET.find(([re]) => (text.match(re)?.length ?? 0) > letters * 0.3)?.[1] ?? null
}

/** Records what one chunk was heard as. Very short chunks say little. */
export function addLanguageVote(votes: string[], heard: unknown, text: string): void {
  const code = heard ?? languageByAlphabet(text)
  if (typeof code !== 'string' || !/^[a-z]{2,3}$/.test(code) || text.trim().length < 12) return
  votes.push(code)
  if (votes.length > VOTES_KEPT) votes.splice(0, votes.length - VOTES_KEPT)
}

/**
 * The lecture's language, or null when there is nothing to change. `text` is
 * recent transcript, `votes` what the transcriber called the last few chunks.
 */
export function decideLanguage(text: string, votes: string[]): string | null {
  const fromText = detectLectureLanguage(text)
  if (fromText === 'en') return 'en'
  const counts = new Map<string, number>()
  for (const v of votes) counts.set(v, (counts.get(v) ?? 0) + 1)
  const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
  // Greek letters are Greek at once. In Latin letters, two chunks that agree are
  // enough to start on, since every later batch checks again.
  const needed = otherAlphabet(text) ? 1 : n === votes.length && !OFTEN_MISHEARD.has(top) ? 2 : MIN_VOTES
  if (top && votes.length >= needed && !CORE.has(top)) {
    // A close relative of one of the seven (Romanian, Catalan) can read as it,
    // so overruling the text needs a stronger majority.
    if (n / votes.length >= (fromText ? 0.8 : 0.6)) return top
  }
  return fromText
}

/**
 * Whether to wait for another chunk before asking about anything: the first
 * one was heard as a language outside the seven, and treating it as English in
 * the meantime puts English definitions on Polish words.
 */
export function shouldWaitForLanguage(votes: string[]): boolean {
  return votes.length > 0 && votes.length < MIN_VOTES && votes.some(v => !CORE.has(v))
}

/** Sentences, including the full stops of Chinese, Japanese, Arabic and Hindi. */
export function splitAnySentences(text: string): string[] {
  return text.split(/(?<=[.!?؟])\s+|(?<=[。！？।])\s*/).map(s => s.trim()).filter(Boolean)
}

// Scripts written without spaces, where words have to be segmented.
const UNSPACED = new Set(['zh', 'yue', 'ja', 'th', 'lo', 'km', 'my'])
// A technical word is long for its language. Letters are denser in these
// scripts than in Greek, Cyrillic or Latin, so the bar is lower.
const MIN_LENGTH: Record<string, number> = {
  zh: 3, yue: 3, ja: 3, ko: 3, he: 5, yi: 5, ar: 6, fa: 6, ur: 6, th: 6, hi: 6, mr: 6, ne: 6, bn: 6, ta: 7, te: 7,
}
const PER_SENTENCE = 4
// The server accepts 24 candidates and 300 characters of sentence.
const MAX_SENTENCE = 280

function wordsOf(sentence: string, lang: string): string[] {
  if (UNSPACED.has(lang)) {
    // Compounds carry the meaning in Chinese and Japanese, and a segmenter
    // splits them, so whole runs of kanji or katakana are taken first.
    const runs = lang === 'ja' ? sentence.match(/[\p{Script=Han}々]{3,8}|[\p{Script=Katakana}ー]{4,}/gu) ?? [] : []
    const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter
    if (!Segmenter) return runs
    const words = [...new Segmenter(lang, { granularity: 'word' }).segment(sentence)].filter(s => s.isWordLike).map(s => s.segment)
    return [...runs, ...words.filter(w => !runs.some(r => r.includes(w)))]
  }
  return sentence.split(/[^\p{L}\p{M}\p{N}'’\-]+/u).map(w => w.replace(/^['’\-]+|['’\-]+$/g, ''))
}

/**
 * Words worth asking about, for a language with no word lists here. Length is
 * the only signal, so the server decides which are real terms
 * (detect-terms returns real: false for the rest).
 */
export function extractAnyCandidates(sentence: string, known: Set<string>, sent: Set<string>, lang: string): Candidate[] {
  const clean = sentence.trim().slice(0, MAX_SENTENCE)
  if (clean.length < (UNSPACED.has(lang) ? 6 : 12)) return []
  const min = MIN_LENGTH[lang] ?? 8
  const picked = new Map<string, string>()
  for (const w of wordsOf(clean, lang)) {
    const abbreviation = /^[A-Z][A-Z0-9]{1,5}$/.test(w)
    if (!abbreviation && (w.length < min || !/\p{L}/u.test(w) || /^\d/.test(w))) continue
    const key = w.toLowerCase()
    if (!known.has(key) && !sent.has(key)) picked.set(key, w)
  }
  // Chinese and Japanese terms are often two characters. Rather than ask about
  // every short word, ask about the longest; the server reads the sentence.
  if (!picked.size && UNSPACED.has(lang)) {
    const longest = wordsOf(clean, lang).filter(w => w.length >= 2 && !known.has(w) && !sent.has(w)).sort((a, b) => b.length - a.length)[0]
    if (longest) picked.set(longest, longest)
  }
  return [...picked.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, PER_SENTENCE)
    .map(([key, term]) => { sent.add(key); return { term, sentence: clean } })
}

/** Enough to keep a broken answer off a card; the server did the judging. */
export function isPlausibleAnyTerm(term: string): boolean {
  const t = term.trim()
  return t.length >= 2 && t.length <= 64 && /\p{L}/u.test(t) && !/^[\p{P}\p{N}\s]/u.test(t) && !/(.)\1{2,}/u.test(t)
}
