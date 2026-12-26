// GENERATED from web/lib/searchLectures.ts by scripts/sync-shared.mjs. Do not edit here.
// Search across every lecture. Pure, no React and no network, tested in
// scripts/test-search.ts.
//
// This runs in the browser, not the database, because History has already
// downloaded the transcripts: searching them again on the server would send
// more, not less, and every keystroke would wait for the connection. Measured
// on 60 lectures of 150,000 characters (the worst case): see the test.
//
// The rule: every word asked for must be somewhere in the lecture, and a
// lecture that has them in one sentence comes first.

export type SearchTab = 'notes' | 'words' | 'transcript'
export interface SearchSource {
  id: string; title: string; module: string | null; startedAt: string; locked: boolean
  notes: string[]                               // one point or heading each
  words: { term: string; definition: string }[]
  transcript: string | null
}
interface Part { tab: SearchTab | 'title'; units: string[]; folded: string; starts: number[] }
export interface SearchDoc { id: string; title: string; module: string | null; startedAt: string; locked: boolean; parts: Part[]; vocab?: Set<string> }
export type Marks = [number, number][]
export interface SearchLine { tab: SearchTab; text: string; marks: Marks }
export interface SearchHit { id: string; title: string; titleMarks: Marks; module: string | null; startedAt: string; lines: SearchLine[]; more: number }
export interface SearchResult { hits: SearchHit[]; locked: number; respelled: { asked: string; used: string[] }[] }

// ── Folding: how text is compared ────────────────────────────────────────────

// Accents, Arabic vowel marks and Hebrew points. Not every combining mark: in
// Hindi or Thai a vowel sign is part of the word.
const MARKS = /[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u0591-\u05c7\u0640]/g
const LETTERS: Record<string, string> = {
  'ß': 'ss', 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ı': 'i', 'ς': 'σ',
  'ى': 'ي', 'ة': 'ه', 'ی': 'ي', 'ک': 'ك', 'ٱ': 'ا', '’': "'", '‘': "'", 'ʼ': "'",
}
const SPECIAL = new RegExp(`[${Object.keys(LETTERS).join('')}]`, 'g')
// eslint-disable-next-line no-control-regex
const ASCII = /^[\x00-\x7f]*$/

export function fold(s: string): string {
  if (ASCII.test(s)) return s.toLowerCase()
  return s.normalize('NFKD').replace(MARKS, '').toLowerCase().replace(MARKS, '').replace(SPECIAL, c => LETTERS[c]).normalize('NFC')
}

// ── Units: what counts as one sentence ───────────────────────────────────────

const UNIT_MAX = 300
export function searchUnits(text: string): string[] {
  const out: string[] = []
  const push = (s: string) => {
    let t = s.trim()
    // Some recognisers give no punctuation at all.
    while (t.length > UNIT_MAX) {
      const sp = t.lastIndexOf(' ', UNIT_MAX)
      const at = sp > UNIT_MAX / 2 ? sp : UNIT_MAX
      out.push(t.slice(0, at).trim())
      t = t.slice(at).trim()
    }
    if (t) out.push(t)
  }
  let from = 0
  // A full stop only ends a sentence before a space, so "3.5" stays whole.
  for (const m of text.matchAll(/[.?!…؟۔]+["'”’)\]]*\s+|[。！？]+["'”’」』]*|\n+/gu)) {
    const end = m.index + m[0].length
    push(text.slice(from, end)); from = end
  }
  push(text.slice(from))
  return out
}

function part(tab: Part['tab'], units: string[]): Part {
  const starts: number[] = []
  const folded: string[] = []
  let at = 0
  for (const u of units) { const f = fold(u); starts.push(at); folded.push(f); at += f.length + 1 }
  return { tab, units, folded: folded.join('\n'), starts }
}

export function prepare(s: SearchSource): SearchDoc {
  return {
    id: s.id, title: s.title, module: s.module, startedAt: s.startedAt, locked: s.locked,
    parts: [
      part('title', s.module ? [s.title, s.module] : [s.title]),
      part('notes', s.notes),
      part('words', s.words.map(w => `${w.term}: ${w.definition}`)),
      part('transcript', s.transcript ? searchUnits(s.transcript) : []),
    ],
  }
}

// ── The question ─────────────────────────────────────────────────────────────

// Written without spaces between words, so any place in the text will do.
const UNSPACED = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}ー'
const TOKEN = new RegExp(`[${UNSPACED}]+|(?:(?![${UNSPACED}])[\\p{L}\\p{N}\\p{M}])+`, 'gu')
const IS_UNSPACED = new RegExp(`^[${UNSPACED}]`, 'u')
const JOINS_WORDS = /^[\p{Script=Arabic}\p{Script=Hebrew}]/u   // "the" and "and" are written onto the word
const LITTLE = new Set('a an the of and or in on to is are was were for with by at it that this what how why does do did'.split(' '))
// A letter that would make this the middle of a longer word.
const WORD = new RegExp(`(?![${UNSPACED}])[\\p{L}\\p{N}]`, 'u')

type Mode = 'whole' | 'start' | 'any'
interface Needle { text: string; mode: Mode }

function needle(token: string): Needle {
  if (IS_UNSPACED.test(token)) return { text: token, mode: 'any' }
  if (JOINS_WORDS.test(token)) {
    const bare = token.replace(/^ال(?=.{3})/u, '')
    return { text: bare, mode: bare.length >= 3 ? 'any' : 'start' }
  }
  // "cell" must not find "excellent", but "gedachtnis" should find
  // "arbeitsgedachtnis".
  return { text: token, mode: token.length <= 2 ? 'whole' : token.length >= 6 ? 'any' : 'start' }
}

export function searchTokens(query: string): string[] {
  const all = [...new Set(fold(query.slice(0, 200)).replace(/'s\b/g, '').match(TOKEN) ?? [])]
  const main = all.filter(t => !LITTLE.has(t))
  const out = (main.length ? main : all).slice(0, 8)
  // One letter of a spaced script would match everything.
  return out.length === 1 && out[0].length === 1 && !IS_UNSPACED.test(out[0]) ? [] : out
}

function* find(text: string, n: Needle): Generator<[number, number]> {
  for (let i = text.indexOf(n.text); i !== -1; i = text.indexOf(n.text, i + n.text.length)) {
    const end = i + n.text.length
    if (n.mode !== 'any' && i > 0 && WORD.test(text[i - 1])) continue
    if (n.mode === 'whole' && end < text.length && WORD.test(text[end])) continue
    yield [i, end]
  }
}
const has = (d: SearchDoc, ns: Needle[]) => d.parts.some(p => ns.some(n => !find(p.folded, n).next().done))

// ── Spelling slips ───────────────────────────────────────────────────────────

// Letters wrong, missing, added or swapped, up to max; otherwise max + 1.
export function slips(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, two[j - 2] + 1)
      row.push(v); if (v < best) best = v
    }
    if (best > max) return max + 1
    two = one; one = row
  }
  return one[b.length]
}

const vocabOf = (d: SearchDoc) => d.vocab ??= new Set(d.parts.flatMap(p => p.folded.split(/[^\p{L}\p{M}]+/u)).filter(w => w.length > 3))

function closest(token: string, docs: SearchDoc[]): string[] {
  const max = token.length >= 9 ? 2 : token.length >= 5 ? 1 : 0
  if (!max || IS_UNSPACED.test(token) || /\d/.test(token)) return []
  const seen = new Map<string, number>()   // word -> how many lectures use it
  for (const d of docs) for (const w of vocabOf(d)) if (Math.abs(w.length - token.length) <= max) seen.set(w, (seen.get(w) ?? 0) + 1)
  let best = max, found: string[] = []
  for (const w of seen.keys()) {
    const n = slips(token, w, best)
    if (n > best) continue
    if (n < best) { best = n; found = [] }
    found.push(w)
  }
  return found.sort((a, b) => seen.get(b)! - seen.get(a)! || a.localeCompare(b)).slice(0, 4)
}

// ── Marks and lines ──────────────────────────────────────────────────────────

const LINE_MAX = 260
function marked(text: string, needles: Needle[][], clip = true): { text: string; marks: Marks } {
  text = text.normalize('NFC')
  // Where each folded letter came from.
  let folded = ''
  const from: number[] = []
  let at = 0
  for (const ch of text) { const f = fold(ch); for (let k = 0; k < f.length; k++) from.push(at); folded += f; at += ch.length }
  from.push(at)
  const raw: Marks = needles.flat().flatMap(n => [...find(folded, n)].map(([s, e]): [number, number] => [from[s], from[e]])).sort((a, b) => a[0] - b[0])
  const marks: Marks = []
  for (const [s, e] of raw) { const last = marks[marks.length - 1]; if (last && s <= last[1]) last[1] = Math.max(last[1], e); else marks.push([s, e]) }
  if (!clip || text.length <= LINE_MAX) return { text, marks }
  let start = Math.max(0, (marks[0]?.[0] ?? 0) - 80)
  if (start > 0) { const sp = text.indexOf(' ', start); if (sp !== -1 && sp < start + 30) start = sp + 1 }
  let end = Math.min(text.length, start + LINE_MAX)
  if (end < text.length) { const sp = text.lastIndexOf(' ', end); if (sp > end - 30) end = sp }
  const before = start > 0 ? '… ' : ''
  const shift = before.length - start
  return {
    text: before + text.slice(start, end) + (end < text.length ? ' …' : ''),
    marks: marks.filter(([s, e]) => s >= start && e <= end).map(([s, e]) => [s + shift, e + shift]),
  }
}

const bits = (n: number) => { let c = 0; for (; n; n &= n - 1) c++; return c }
const TAB_ORDER: SearchTab[] = ['notes', 'words', 'transcript']

/** Null when there is nothing to search for yet. */
export function searchLectures(docs: SearchDoc[], query: string): SearchResult | null {
  const tokens = searchTokens(query)
  if (!tokens.length) return null
  const respelled: SearchResult['respelled'] = []
  const needles: Needle[][] = []
  for (const t of tokens) {
    let ns = [needle(t)]
    // Only when nobody said it as typed: "affect" must not bring up "effect".
    if (!docs.some(d => has(d, ns))) {
      const own = closest(t, docs.filter(d => !d.locked))
      const used = own.length ? own : closest(t, docs)
      if (!used.length) return { hits: [], locked: 0, respelled: [] }
      respelled.push({ asked: t, used })
      ns = used.map(text => ({ text, mode: 'whole' as const }))
    }
    needles.push(ns)
  }
  const phrase = tokens.length > 1 ? fold(query).replace(/\s+/g, ' ').trim() : ''
  const full = (1 << tokens.length) - 1

  let locked = 0
  const ranked: { hit: SearchHit; key: number[] }[] = []
  for (const d of docs) {
    if (!needles.every(ns => has(d, ns))) continue
    if (d.locked) { locked++; continue }
    // Which words each sentence has.
    const units: { p: Part; i: number; mask: number; score: number }[] = []
    for (const p of d.parts) {
      const masks = new Map<number, number>()
      needles.forEach((ns, k) => ns.forEach(n => {
        let i = 0
        for (const [s] of find(p.folded, n)) {
          while (i + 1 < p.starts.length && p.starts[i + 1] <= s) i++
          masks.set(i, (masks.get(i) ?? 0) | (1 << k))
        }
      }))
      for (const [i, mask] of masks) {
        const said = !!phrase && p.folded.slice(p.starts[i], p.starts[i + 1] ?? undefined).includes(phrase)
        units.push({ p, i, mask, score: bits(mask) * 2 + (said ? 1 : 0) })
      }
    }
    const top = Math.max(...units.map(u => u.score))
    const isTerm = (u: typeof units[number]) => u.p.tab === 'words' && [...find(fold(u.p.units[u.i].split(':')[0]), needles.flat()[0])].length > 0
    const place = Math.max(...units.filter(u => u.score === top).map(u => u.p.tab === 'title' ? 2 : isTerm(u) ? 1 : 0))

    // The best line from each part, then whatever is still needed so that
    // every word asked for can be seen.
    const body = units.filter(u => u.p.tab !== 'title').sort((a, b) => b.score - a.score || a.i - b.i)
    const chosen = TAB_ORDER.map(tab => body.find(u => u.p.tab === tab)).filter(u => u !== undefined)
    let seen = [...chosen, ...units.filter(u => u.p.tab === 'title')].reduce((m, u) => m | u.mask, 0)
    while (seen !== full) {
      const next = body.find(u => u.mask & ~seen)
      if (!next) break
      chosen.push(next); seen |= next.mask
    }
    ranked.push({
      key: [top, place, Date.parse(d.startedAt) || 0],
      hit: {
        id: d.id, title: d.title, titleMarks: marked(d.title, needles, false).marks, module: d.module, startedAt: d.startedAt,
        lines: chosen.sort((a, b) => TAB_ORDER.indexOf(a.p.tab as SearchTab) - TAB_ORDER.indexOf(b.p.tab as SearchTab))
          .map(u => ({ tab: u.p.tab as SearchTab, ...marked(u.p.units[u.i], needles) })),
        more: body.length - chosen.length,
      },
    })
  }
  ranked.sort((a, b) => b.key[0] - a.key[0] || b.key[1] - a.key[1] || b.key[2] - a.key[2])
  return { hits: ranked.map(r => r.hit), locked, respelled }
}
