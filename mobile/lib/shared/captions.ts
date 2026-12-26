// GENERATED from web/lib/captions.ts by scripts/sync-shared.mjs. Do not edit here.
// Caption and transcript files a student can download for a lecture they did
// not record: Panopto, Echo360, Zoom, Teams and YouTube. Turns any of them
// into plain running text, the same thing a recording ends up as.
//
// Pure: bytes in, text out, no React and no network, so it is testable with
// node and runs entirely on the student's own computer.
//
// Speaker names are always dropped. A seminar's captions name every student
// who spoke, and none of them agreed to be in someone else's notes.

export type CaptionProblem =
  | 'empty'      // nothing in the file
  | 'not_text'   // a video, a picture, a PDF with the wrong ending
  | 'web_page'   // the sign-in page, saved instead of the captions
  | 'chat'       // Zoom's chat file: other students' messages
  | 'no_words'   // times but no speech
export type CaptionResult = { ok: true; text: string; timed: boolean; minutes: number | null } | { ok: false; problem: CaptionProblem }

interface Cue { start: number; end: number; lines: string[] }

// ── Reading the bytes ────────────────────────────────────────────────────────

const CP1252 = [...'€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ']
// By hand, as the iPhone's own decoder only knows UTF-8.
const CHUNK = 8192
function utf16(bytes: Uint8Array, start: number, big: boolean): string {
  let out = ''
  const codes: number[] = []
  for (let i = start; i + 1 < bytes.length; i += 2) {
    codes.push(big ? (bytes[i] << 8) | bytes[i + 1] : (bytes[i + 1] << 8) | bytes[i])
    if (codes.length === CHUNK) { out += String.fromCharCode(...codes); codes.length = 0 }
  }
  return out + String.fromCharCode(...codes)
}
function cp1252(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    let part = ''
    for (const b of bytes.subarray(i, i + CHUNK)) part += b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80] : String.fromCharCode(b)
    out += part
  }
  return out
}
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return utf16(bytes, 2, false)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return utf16(bytes, 2, true)
  // UTF-16 without its marker: nearly every other byte of ordinary text is 0.
  const n = Math.min(bytes.length, 2000)
  let even = 0, odd = 0
  for (let i = 0; i < n; i++) if (bytes[i] === 0) { if (i % 2) odd++; else even++ }
  if (n >= 8 && odd > n * 0.3 && even < n * 0.05) return utf16(bytes, 0, false)
  if (n >= 8 && even > n * 0.3 && odd < n * 0.05) return utf16(bytes, 0, true)
  // Older Windows programs save plain Western text that is not valid UTF-8.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return cp1252(bytes) }
}

const looksBinary = (s: string) => {
  const head = s.slice(0, 4000)
  const odd = (head.match(/[\u0000-\u0008\u000e-\u001f\ufffd]/g) ?? []).length
  return odd > head.length * 0.02 || /^(?:%PDF-|PK\u0003\u0004)/.test(head)
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '', shy: '', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä', deg: '°', pound: '£', euro: '€', times: '×',
}
export function unescapeEntities(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all
    const code = parseInt(hex ?? dec, hex ? 16 : 10)
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ''
  })
}

// Sounds and stage directions, not speech.
const SOUND = String.raw`(?:(?:upbeat|soft|gentle|background|intro|outro|dramatic) )?(?:music|musique|musik)(?: playing| fades?| continues)?|applause|laughter|laughs|laughing|chuckles|coughs?|coughing|clears throat|silence|no speech|no audio|blank_audio|inaudible|indistinct|crosstalk|background noise|noise|sighs?|foreign`
const SOUNDS = new RegExp(String.raw`[\[(]\s*(?:${SOUND})\s*[\])]`, 'giu')

// <c.yellow>, <i>, <00:00:01.200>, {\an8}, position leftovers and music notes.
// Only things shaped like a tag, so "p < 0.05 and n > 30" survives.
function cleanLine(raw: string): string {
  const noTags = raw.replace(/<\/?(?:[a-z][a-z0-9]*(?:[.\s][^<>]*)?|\d[\d:.,]*)\/?>/gi, '').replace(/\{\\[^}]*\}/g, '')
  return unescapeEntities(noTags).replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(SOUNDS, ' ').replace(/[♪♫]+/g, ' ').replace(/^\s*(?:>>+|-(?=\s))\s*/, '').replace(/\s+/g, ' ').trim()
}

// ── Speakers ─────────────────────────────────────────────────────────────────

// Labels a lecturer or a note-taker writes before a colon. Never a person.
const LABELS = new Set(('note notes example examples question questions answer answers definition remember important warning tip aim aims objective '
  + 'objectives summary conclusion introduction method methods result results discussion reference references step part week chapter lecture topic slide section '
  + 'q a eg ie so but and then first second third finally also now today next key hint proof theorem lemma formula equation figure table case').split(' '))
const PARTICLE = /^(?:de|da|del|della|di|du|la|le|van|von|der|den|dos|bin|ibn|al|el|af|av|ten|ter|y|e)$/u

const nameWords = (s: string) => s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').trim().split(/[\s,]+/).filter(Boolean)
/** Shaped like a person or an account: "Priya Patel", "SMITH, John (Student)", "Speaker 2", "js1234@uni.ac.uk". */
function nameShaped(s: string): boolean {
  if (!s || s.length > 70 || /[.!?;"“”]\s|[!?;"“”]$/.test(s)) return false
  if (/^\S+@\S+$/.test(s)) return true
  const w = nameWords(s)
  if (!w.length || w.length > 6) return false
  if (w.length === 1 && LABELS.has(w[0].toLowerCase())) return false
  return w.every((x, i) => /^[\p{Lu}\p{Lt}\p{Lo}]/u.test(x) || (i > 0 && (PARTICLE.test(x) || /^\d+$/.test(x))) || /^[a-z]+[._]?[a-z]*\d+$/i.test(x))
}
const PREFIX = /^([^:：]{1,70})[:：]\s*(?=\S|$)(?!\/\/)/u
const prefixOf = (line: string): string | null => {
  const m = PREFIX.exec(line)
  // "at 10:30 we" is a time, not somebody called "at 10".
  if (!m || /\d$/.test(m[1]) && /^\d/.test(line.slice(m[0].length)) && !/\s/.test(m[0].slice(m[1].length + 1))) return null
  return m[1].trim()
}

/** Which "Name:" openings in this file are speakers. Judged over the whole
 *  file: Zoom names every caption, while "Working Memory: a system" is speech. */
function speakersIn(units: string[], strict: boolean): Set<string> {
  const seen = new Map<string, number>()
  let withPrefix = 0
  for (const u of units) {
    const p = prefixOf(u)
    if (!p || !nameShaped(p)) continue
    withPrefix++
    seen.set(p, (seen.get(p) ?? 0) + 1)
  }
  const out = new Set<string>()
  const wholeFile = units.length > 0 && withPrefix >= units.length * 0.3 && withPrefix >= 2
  for (const [p, n] of seen) {
    const obvious = /^(?:speaker|participant|unknown speaker|student|lecturer|professor|instructor|presenter|host)\b.{0,12}$/iu.test(p) || /^(?:dr|prof|professor|mr|mrs|ms|miss)\.?\s/iu.test(p) || /@/.test(p)
    if (obvious || (strict ? wholeFile && n >= 3 && nameWords(p).length >= 2 : wholeFile || n >= 3)) out.add(p)
  }
  return out
}
const dropSpeaker = (line: string, speakers: Set<string>) => {
  const p = speakers.size ? prefixOf(line) : null
  return p && speakers.has(p) ? line.replace(PREFIX, '').trim() : line
}

/** Older Teams files give the name a line of its own at the top of every caption. */
function namesOnTop(units: string[][]): boolean {
  if (units.length < 2 || units.some(u => u.length < 2)) return false
  const top = units.map(u => u[0])
  const said = units.map(u => u.slice(1).join('')).join('')
  return top.filter(t => nameShaped(t) && nameWords(t).length >= 2).length >= units.length * 0.8
    && new Set(top).size < top.length
    && said !== said.toUpperCase()   // a file all in capitals makes every line look like a name
}

// ── Cues ─────────────────────────────────────────────────────────────────────

const STAMP = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?`
const ARROW = new RegExp(String.raw`^\s*${STAMP}\s*-+\s*>\s*${STAMP}(?:\s.*)?$`)
const secs = (h?: string, m?: string, s?: string, f?: string) => Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0) + (f ? Number(`0.${f}`) : 0)
const CUE_ID = /^(?:\d+|[0-9a-f]{8}-[0-9a-f-]{20,}(?:\/\S+)?|cue[-_ ]?\d+)$/i

function cuesFrom(lines: string[]): Cue[] {
  const cues: Cue[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = ARROW.exec(lines[i])
    if (!m) continue
    const body: string[] = []
    let j = i + 1
    while (j < lines.length && !ARROW.test(lines[j])) body.push(lines[j++])
    // What sits just above the next time is that caption's own number or name.
    if (j < lines.length && body.length) {
      let k = body.length - 1
      while (k >= 0 && !body[k].trim() && body.length - k <= 1) k--
      if (k >= 0 && (CUE_ID.test(body[k].trim()) || (k > 0 && !body[k - 1].trim() && body[k].trim() && body.slice(0, k - 1).some(b => b.trim())))) body.length = k
    }
    // Comment and style blocks between captions.
    const kept: string[] = []
    let skip = false
    for (let k = 0; k < body.length; k++) {
      const t = body[k].trim()
      if (!t) { skip = false; continue }
      if ((k === 0 || !body[k - 1].trim()) && /^(?:NOTE|STYLE|REGION)\b/.test(t) && k > 0) skip = true
      if (!skip) kept.push(body[k])
    }
    cues.push({ start: secs(m[1], m[2], m[3], m[4]), end: secs(m[5], m[6], m[7], m[8]), lines: kept })
    i = j - 1
  }
  return cues
}

// Tags can run over a line break: <v Jane Smith>first line\nsecond line</v>.
const cueLines = (c: Cue): string[] =>
  c.lines.join('\n').replace(/<v(?:\.[^\s>]*)?(?:\s[^>]*)?>/gi, '').replace(/<\/v>/gi, '').split('\n').map(cleanLine).filter(Boolean)

const fold = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean)
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

// YouTube, and live captions saved from Teams, show each line twice as it
// scrolls up, or show a line again with one more word. Judged over the whole
// file, because a lecturer who says "very, very" must keep both.
function isRolling(cues: string[][]): boolean {
  let pairs = 0, shared = 0
  for (let i = 1; i < cues.length; i++) {
    const a = cues[i - 1], b = cues[i]
    if (!a.length || !b.length) continue
    pairs++
    const last = a[a.length - 1]
    if (b[0] === last || (wordsOf(last).length >= 2 && b.join(' ').startsWith(`${a.join(' ')} `))) shared++
  }
  return (shared >= 3 && shared >= pairs * 0.25) || (shared >= 2 && shared >= pairs * 0.5)
}

function unroll(cues: string[][]): string[][] {
  const out: string[][] = []
  let shown: string[] = []   // the words of the caption just before
  for (const lines of cues) {
    const words = wordsOf(lines.join(' '))
    const a = shown.map(fold), b = words.map(fold)
    let k = Math.min(a.length, b.length)
    while (k > 0 && !same(a.slice(a.length - k), b.slice(0, k))) k--
    // One word in common is more often speech ("very | very") than scrolling.
    if (k === 1 && a.length > 1 && b.length > 1) k = 0
    const fresh = words.slice(k)
    if (fresh.length) out.push([fresh.join(' ')])
    if (words.length) shown = words
  }
  return out
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/
/** One running text. Captions cut sentences anywhere, so a space joins them;
 *  Chinese and Japanese are written without one. */
function joined(parts: string[]): string {
  let out = ''
  for (const p of parts) {
    const t = p.trim()
    if (!t) continue
    out += (out && !(CJK.test(out[out.length - 1]) && CJK.test(t[0])) ? ' ' : '') + t
  }
  return out.replace(/\s+/g, ' ').replace(/ ([,.;:!?])(?=\s|$)/g, '$1').trim()
}

// ── Transcripts without arrows (Teams Word files, Echo360, Panopto and Otter text) ──

const TIME = String.raw`[\[(]?(?:(?:\d{1,2}:)?\d{1,3}:\d{2}(?:[.,]\d{1,3})?)[\])]?`
const ONLY_TIME = new RegExp(String.raw`^${TIME}(?:\s*(?:-+>?|–|to)\s*${TIME})?$`)
const TIME_FIRST = new RegExp(String.raw`^(${TIME})(?:\s*(?:-+>?|–)\s*${TIME})?\s*[-–|]?\s+(.*)$`)
const TIME_LAST = new RegExp(String.raw`^(.{1,80}?)[\s,|-]+(${TIME})$`)
const seconds = (t: string) => { const p = t.replace(/[^\d:.,]/g, '').replace(',', '.').split(':').map(Number); return p.reduce((a, b) => a * 60 + b, 0) }
const TEAMS_NOISE = /^(?:.{1,60} (?:started|stopped) transcription|(?:Meeting )?(?:Transcript|Recording)(?: .{0,20})?|\d+h \d+m(?: \d+s)?|\d+m \d+s|\d+ ?(?:min|mins|minutes))$/i

function timedLines(lines: string[]): { minutes: number | null; parts: string[] } | null {
  const times: number[] = []
  for (const l of lines) {
    const last = TIME_LAST.exec(l)
    const t = ONLY_TIME.test(l) ? l.split(/\s*(?:-+>?|–|to)\s*/)[0] : TIME_FIRST.exec(l)?.[1] ?? (last && nameShaped(last[1].trim()) ? last[2] : null)
    if (t) times.push(seconds(t))
  }
  // Real timings only ever go up. Three times mentioned in notes do not make a transcript.
  const rising = times.filter((t, i) => i === 0 || t >= times[i - 1] - 5).length
  if (times.length < 3 || times.length < lines.length * 0.15 || rising < times.length * 0.9) return null

  const parts: string[] = []
  const names = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (ONLY_TIME.test(l)) {
      // Some files put the name on a line of its own, above or below the time.
      const next = lines[i + 1]
      if (next && nameShaped(next) && nameWords(next).length >= 2 && lines.filter(x => x === next).length >= 2) { names.add(next); i++ }
      continue
    }
    if (TEAMS_NOISE.test(l) || names.has(l)) continue
    const last = TIME_LAST.exec(l)
    if (last && nameShaped(last[1].trim())) { names.add(last[1].trim()); continue }
    const first = TIME_FIRST.exec(l)
    if (!first) { parts.push(l); continue }
    const rest = first[2].trim()
    // "00:01:05 Jane Smith" on its own line is a heading for what follows.
    const nextTimed = !lines[i + 1] || TIME_FIRST.test(lines[i + 1]) || ONLY_TIME.test(lines[i + 1])
    if (!nextTimed && nameShaped(rest) && nameWords(rest).length >= 2) { names.add(rest); continue }
    parts.push(rest)
  }
  return { minutes: Math.round(Math.max(...times) / 60), parts }
}

// ── The two doors in ─────────────────────────────────────────────────────────

const CHAT = /^\d{1,2}:\d{2}:\d{2}\s+(?:From\s+.+?\s+(?:to|To)\s+|\S.*\bto\s+Everyone\b)/
const words3 = (s: string) => wordsOf(s).length >= 3 || CJK.test(s)

export function captionsToText(raw: string): CaptionResult {
  const src = raw.replace(/^\ufeff/, '')
  if (!src.trim()) return { ok: false, problem: 'empty' }
  if (looksBinary(src)) return { ok: false, problem: 'not_text' }
  if (/^\s*(?:<!doctype html|<html[\s>])/i.test(src)) return { ok: false, problem: 'web_page' }
  const lines = src.split(/\r\n|\r|\n|\u2028|\u2029/)
  const filled = lines.filter(l => l.trim())
  const chats = filled.filter(l => CHAT.test(l)).length
  if (chats >= 1 && chats >= filled.length * 0.3) return { ok: false, problem: 'chat' }

  const cues = cuesFrom(lines)
  if (cues.length) {
    const seen = new Set<string>()
    const units: string[][] = []
    for (const c of cues) {
      const ls = cueLines(c)
      // Pictures for the player's scrub bar, not speech.
      if (!ls.length || ls.every(l => /^\S+\.(?:jpe?g|png|webp)(?:#\S*)?$/i.test(l))) continue
      const key = `${c.start}|${c.end}|${ls.join('\n')}`
      if (seen.has(key)) continue
      seen.add(key)
      units.push(ls)
    }
    const spoken = namesOnTop(units) ? units.map(u => u.slice(1)) : units
    const speakers = speakersIn(spoken.map(u => u[0]), false)
    const plain = spoken.map(u => u.map(l => dropSpeaker(l, speakers)).filter(Boolean)).filter(u => u.length)
    const text = joined((isRolling(plain) ? unroll(plain) : plain).flat())
    if (!words3(text)) return { ok: false, problem: 'no_words' }
    return { ok: true, text, timed: true, minutes: Math.round(cues.reduce((a, c) => Math.max(a, c.end), 0) / 60) }
  }
  if (/^\s*WEBVTT/.test(src)) return { ok: false, problem: 'no_words' }

  const clean = filled.map(cleanLine).filter(Boolean)
  const timed = timedLines(clean)
  const parts = timed?.parts ?? clean
  const speakers = speakersIn(parts, !timed)
  const text = timed ? joined(parts.map(l => dropSpeaker(l, speakers)))
    // No times at all: somebody's own text. Its lines are theirs, so keep them.
    : speakers.size ? parts.map(l => dropSpeaker(l, speakers)).filter(Boolean).join('\n') : src.trim()
  if (!words3(text)) return { ok: false, problem: 'no_words' }
  return { ok: true, text, timed: !!timed, minutes: timed?.minutes ?? null }
}

export const captionFile = (bytes: Uint8Array): CaptionResult =>
  !bytes.length ? { ok: false, problem: 'empty' } : captionsToText(decodeText(bytes))

/** The lines of a Word file's word/document.xml, one per paragraph or line break. */
export function docxLines(xml: string): string[] {
  return xml.split(/<\/w:p>/).flatMap(p => {
    let s = ''
    for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(br|cr)(?:\s[^>]*)?\/?>|<w:tab(?:\s[^>]*)?\/>/g)) s += m[1] !== undefined ? m[1] : m[2] ? '\n' : '\t'
    return s.split('\n')
  }).map(l => unescapeEntities(l).trim()).filter(Boolean)
}
export const captionDocx = (xml: string): CaptionResult => captionsToText(docxLines(xml).join('\n'))

export const CAPTION_PROBLEMS: Record<CaptionProblem, string> = {
  empty: 'This file is empty. Try downloading it again.',
  not_text: 'This is not a caption file. Look for one ending in .vtt, .srt, .txt or .docx.',
  web_page: 'This is a web page, not the captions. Your university’s site may have asked you to sign in. Sign in there, then download the captions again.',
  chat: 'This is the meeting chat, not the captions. It holds other people’s messages, so it was not added.',
  no_words: 'There are no spoken words in this file.',
}
