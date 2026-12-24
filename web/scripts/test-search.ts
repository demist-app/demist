// Search across lectures (lib/searchLectures.ts): the awkward cases, then how
// long the worst case takes.
//   npx tsx scripts/test-search.ts
import { gzipSync } from 'node:zlib'
import { readFileSync, readdirSync } from 'node:fs'
import { fold, prepare, searchLectures, searchTokens, searchUnits, slips, type SearchSource } from '../lib/searchLectures'

let bad = 0
const check = (ok: unknown, msg: string, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 400)}`}`); if (!ok) bad++ }
const src = (id: string, o: Partial<SearchSource> = {}): SearchSource =>
  ({ id, title: 'Lecture', module: null, startedAt: '2026-12-01T10:00:00Z', locked: false, notes: [], words: [], transcript: null, ...o })
const docs = [
  src('apart', { startedAt: '2026-12-20T10:00:00Z', transcript: 'Working hours are nine to five. Your memory of the talk will fade.' }),
  src('same', { transcript: 'Today is about a model. Baddeley proposed working memory in 1974. It holds 3.5 items.', notes: ['The phonological loop holds sounds.'] }),
  src('bio', { title: 'Cell biology', module: 'Biology 101', transcript: 'An excellent talk on mitochondria and the café on campus. Broca’s area is elsewhere.', words: [{ term: 'Mitochondria', definition: 'Make energy for the cell.' }] }),
  src('ar', { transcript: 'تحدثنا عن الذَّاكِرَة العاملة. ثم انتقلنا إلى الإدراك؟ نعم.' }),
  src('zh', { transcript: '今天我们讨论工作记忆的模型。中央执行系统负责注意力！然后是DNA复制。' }),
  src('de', { transcript: 'Das Arbeitsgedächtnis hat eine begrenzte Kapazität. Die Straße ist lang.' }),
  src('old', { locked: true, title: 'Osmosis', transcript: 'Mitochondria again, and osmosis.' }),
].map(prepare)
const ids = (q: string) => searchLectures(docs, q)?.hits.map(h => h.id) ?? null
const line = (q: string, id: string, tab: string) => searchLectures(docs, q)?.hits.find(h => h.id === id)?.lines.find(l => l.tab === tab)
const lit = (l?: { text: string; marks: [number, number][] }) => l?.marks.map(([s, e]) => l.text.slice(s, e))

check(ids('working memory')?.join() === 'same,apart', 'the same sentence comes before a newer lecture with the words apart', ids('working memory'))
check(ids('MEMORY working')?.[0] === 'same', 'word order and capitals do not matter')
check(ids('working unicorn')?.length === 0, 'every word must be in the lecture')
check(line('working memory', 'apart', 'transcript') && searchLectures(docs, 'working memory')!.hits[1].lines.length === 2, 'words apart: both sentences are shown')
check(lit(line('cafe', 'bio', 'transcript'))?.join() === 'café', 'cafe finds café and marks it whole', line('cafe', 'bio', 'transcript'))
check(ids('CAFÉ')?.[0] === 'bio' && ids('cafe\u0301')?.[0] === 'bio', 'accents typed either way')
check(lit(line('broca', 'bio', 'transcript'))?.join() === 'Broca' && ids("broca's area")?.[0] === 'bio', 'curly and straight apostrophes')
const cell = searchLectures(docs, 'cell')!
check(cell.hits.length === 1 && !cell.hits[0].lines.some(l => l.tab === 'transcript'), 'cell does not find excellent', cell)
check(cell.hits[0].titleMarks.length === 1, 'the name is marked')
check(ids('biology 101')?.[0] === 'bio', 'module names')
check(ids('energy')?.[0] === 'bio' && line('energy', 'bio', 'words'), 'definitions')
check(line('phonological', 'same', 'notes'), 'notes')
check(ids('3.5')?.includes('same') && searchUnits('It is 3.5 now. Next.').length === 2, 'a decimal is not the end of a sentence')

check(ids('ذاكرة')?.join() === 'ar' && ids('الذاكرة')?.join() === 'ar', 'Arabic, with and without vowel marks and "the"', ids('ذاكرة'))
check(lit(line('ذاكرة', 'ar', 'transcript'))?.join().includes('ذَّاكِرَة'), 'Arabic mark covers the written word', line('ذاكرة', 'ar', 'transcript'))
check(ids('الادراك')?.join() === 'ar', 'Arabic hamza left out')
check(ids('工作记忆')?.join() === 'zh' && lit(line('工作记忆', 'zh', 'transcript'))?.join() === '工作记忆', 'Chinese')
check(line('工作记忆', 'zh', 'transcript')?.text === '今天我们讨论工作记忆的模型。', 'Chinese sentence cut in the right place', line('工作记忆', 'zh', 'transcript'))
check(ids('dna 复制')?.join() === 'zh' && ids('记')?.join() === 'zh', 'Chinese with Latin letters, and one character')
check(ids('gedachtnis')?.join() === 'de' && ids('strasse')?.join() === 'de' && ids('STRAẞE')?.join() === 'de', 'German compounds and sharp s')

const slip = searchLectures(docs, 'mitocondria')!
check(slip.hits[0]?.id === 'bio' && slip.respelled[0]?.used.includes('mitochondria') && lit(slip.hits[0].lines[0])?.length, 'a spelling slip is understood and said', slip)
check(ids('pholonogical')?.length === 0 || ids('pholonogical')?.[0] === 'same', 'a worse slip finds the right one or nothing')
check(ids('phonoligical loop')?.[0] === 'same', 'one slip and one right word')
check(ids('modle')?.[0] === 'same', 'swapped letters')
check(ids('hols')?.length === 0, 'short words are not guessed')
check(slips('effect', 'affect', 1) === 1 && slips('abcd', 'dcba', 2) === 3, 'counting slips')
const both = [src('a', { transcript: 'The affect was flat.' }), src('b', { transcript: 'The effect was large.' })].map(prepare)
check(searchLectures(both, 'affect')!.hits.map(h => h.id).join() === 'a', 'a word spelled right is never swapped for a neighbour')

const old = searchLectures(docs, 'osmosis')!
check(old.locked === 1 && old.hits.length === 0 && !JSON.stringify(old).includes('Osmosis'), 'an older lecture is counted and nothing of it is returned', old)
check(searchLectures(docs, 'mitochondria')!.locked === 1, 'counted next to open ones')
for (const q of ['', '  ', '.*', '%', '\\', '((', 'a', "'"]) check(ids(q) === null, `nothing to search for: ${JSON.stringify(q)}`)
check((ids('the')?.length ?? 0) > 0, 'only little words still works')
check(searchTokens('what is the role of memory').join() === 'role,memory', 'little words are left out when there are others')
check(ids('$& __proto__')?.length === 0, 'signs are harmless')
check(ids('x'.repeat(5000))?.length === 0, 'a huge question is cut short')
const long = prepare(src('long', { transcript: `${'word '.repeat(4000)}needle ${'word '.repeat(4000)}` }))
const l = searchLectures([long], 'needle')!.hits[0].lines[0]
check(l.text.length <= 310 && lit(l)?.join() === 'needle', 'no punctuation: still a short line with the mark right', l)
const def = searchLectures([prepare(src('d', { words: [{ term: 'T', definition: `${'padding '.repeat(60)}needle ${'more '.repeat(60)}` }] }))], 'needle')!.hits[0].lines[0]
check(def.text.length < 280 && lit(def)?.join() === 'needle', 'a long definition is cut around the match', def)
check(fold('İstanbul') === 'istanbul' && fold('ﬁnal') === 'final' && fold('한국어') === '한국어', 'folding Turkish, joined letters, Korean')

// The worst case: 60 lectures of 150,000 characters, real English prose.
const prose = readdirSync('node_modules', { recursive: true, encoding: 'utf8' }).filter(f => /README\.md$|CHANGELOG\.md$|[\\/]docs[\\/].*\.mdx?$/i.test(f)).slice(0, 1500)
  .map(f => { try { return readFileSync(`node_modules/${f}`, 'utf8') } catch { return '' } }).join('\n').replace(/```[\s\S]*?```/g, ' ').replace(/[^A-Za-z .,?'\n]/g, ' ').replace(/ +/g, ' ')
const N = 60, LEN = 150_000
const text = (i: number) => prose.slice((i * LEN) % Math.max(1, prose.length - LEN)).slice(0, LEN)
const heavy = Array.from({ length: N }, (_, i) => src(`h${i}`, { transcript: text(i) }))
const raw = JSON.stringify(heavy.map(h => ({ id: h.id, transcript: h.transcript })))
const time = <T,>(name: string, f: () => T) => { const t = performance.now(); const r = f(); console.log(`     ${name}: ${Math.round(performance.now() - t)} ms`); return r }
const gz = gzipSync(raw).length
console.log(`     ${prose.length >= N * LEN ? 'distinct' : 'repeating'} prose; ${(raw.length / 1e6).toFixed(1)} MB, ${(gz / 1e6).toFixed(2)} MB compressed, ${(gz * 8 / 1.6e6).toFixed(0)} s at 1.6 Mbit/s`)
const ready = time('get ready (once)', () => heavy.map(prepare))
const t0 = performance.now()
time('one common word', () => searchLectures(ready, 'component'))
time('three words', () => searchLectures(ready, 'server error request'))
time('a word nobody said, first time (builds the word list)', () => searchLectures(ready, 'authentcation'))
time('a slip after that', () => searchLectures(ready, 'configuraton'))
check(performance.now() - t0 < 8000, 'the worst case is quick enough')

console.log(bad ? `${bad} FAILED` : 'ALL PASSED')
process.exitCode = bad ? 1 : 0
