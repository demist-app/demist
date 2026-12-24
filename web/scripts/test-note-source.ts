// npx tsx scripts/test-note-source.ts
// Points are matched to a lecture as it is really said: numbers in words,
// repeats, asides, two topics that share half their vocabulary. want is a
// phrase the shown sentence must contain; null means it must say it is unsure.
import assert from 'node:assert/strict'
import { makeSourceFinder } from '../lib/noteSource'

const T = `Okay so good morning everyone, can people hear me at the back. Today we're going to do memory, so encoding, storage and retrieval, and then we'll look at why people forget. The essay is due on the twelfth of December at noon. So Atkinson and Shiffrin in nineteen sixty eight had this multi store model. They said information goes through a sensory register, then a short term store, then a long term store. Short term memory holds about seven items, plus or minus two, that's Miller. And without rehearsal it's gone in about eighteen seconds, that's Peterson and Peterson. Um, right. Now the problem is patient K F. Shallice and Warrington found his verbal short term memory was terrible but his visual memory was basically fine. So there can't be just one short term store. That's where Baddeley and Hitch come in, nineteen seventy four, with working memory. There's a central executive which directs attention. It doesn't store anything itself, that's really important. Then the phonological loop, that holds sounds, spoken words, and you refresh it by repeating things under your breath. The visuospatial sketchpad does images and where things are in space. In two thousand Baddeley added the episodic buffer, which pulls it all together and holds about four chunks. Okay now forgetting. One idea is interference, so similar memories get mixed up. Proactive interference is when old learning gets in the way of new learning. Retroactive interference is when new learning gets in the way of old learning. McGeoch and McDonald showed that in nineteen thirty one, with lists of words, and synonyms were the worst. The other idea is retrieval failure, so it's in there but you haven't got the cue. Godden and Baddeley did this with divers, they learned words underwater or on the beach. Recall was about forty percent worse when the place didn't match. The rate was 0.5 words a second. Critics say the central executive is vague and hard to test. Any questions. No. Okay, see you Thursday in room G fourteen.`

const cases: [string, string | null][] = [
  ['Atkinson and Shiffrin proposed the multi-store model in 1968.', 'multi store model'],
  ['Information passes from the sensory register to the short-term store and then the long-term store.', 'sensory register'],
  ['Without rehearsal, short-term memories are lost in about 18 seconds.', 'eighteen seconds'],
  ['KF had poor verbal short-term memory but intact visual memory.', 'visual memory was basically fine'],
  ['Baddeley and Hitch proposed working memory in 1974.', 'nineteen seventy four'],
  ['The central executive directs attention but does not store anything itself.', 'directs attention'],
  ['The phonological loop holds sounds and is refreshed by repeating words under your breath.', 'phonological loop'],
  ['The episodic buffer, added by Baddeley in 2000, holds about 4 chunks.', 'episodic buffer'],
  // Mirror images: only the order of the same words tells them apart, so
  // the name is what must decide.
  ['Proactive interference: old learning gets in the way of new learning.', 'Proactive interference'],
  ['Retroactive interference: new learning gets in the way of old learning.', 'Retroactive interference'],
  ['McGeoch and McDonald (1931) found synonyms interfered most.', 'synonyms were the worst'],
  ['Divers learned words underwater or on a beach.', 'underwater'],
  ['Recall was 40% worse when the place did not match.', 'forty percent worse'],
  ['Words were presented at a rate of 0.5 words a second.', '0.5 words a second'],
  ['The central executive has been criticised as vague and hard to test.', 'Critics say'],
  // Not said, though on the topic and full of words that were.
  ['Memory consolidation during sleep strengthens hippocampal traces.', null],
  ['Anderson argued that interference is caused by active inhibition of competing memories.', null],
  ['The model has practical applications in classrooms and eyewitness testimony.', null],
  ['Memory is important.', null],
  ['Ask Priya about this one', null],
  ['', null],
]
const find = makeSourceFinder(T)
let wrong = 0
for (const [point, want] of cases) {
  const got = find(point)
  const ok = want === null ? got === null : !!got?.said.includes(want)
  if (!ok) { wrong++; console.log('WRONG', JSON.stringify(point), '->', got?.said ?? null) }
}
console.log(`${cases.length - wrong} of ${cases.length} right`)

// The parts around it, and a decimal point not read as the end of a sentence.
const buffer = find('The episodic buffer holds 4 chunks.')!
assert(buffer.before.includes('sketchpad') && buffer.after.includes('forgetting'))
assert(find('Words came at 0.5 words a second.')!.said.includes('0.5 words'))
// First and last sentences have nothing on one side.
assert.equal(find('Good morning everyone, can people hear me at the back')!.before, '')
// No punctuation at all: still a readable length, not the whole lecture.
const flat = makeSourceFinder(T.replace(/[.,]/g, ''))('The episodic buffer, added by Baddeley in 2000, holds about 4 chunks.')
assert(flat && flat.said.includes('episodic buffer') && flat.said.split(' ').length <= 100, 'unpunctuated speech')
// Other scripts.
const zh = makeSourceFinder('今天我们讲记忆。工作记忆模型是由巴德利提出的。语音环路储存声音和口语。明天见。')
assert(zh('语音环路储存声音。')?.said.includes('语音环路'))
const ar = makeSourceFinder('صباح الخير. الذاكرة العاملة نموذج اقترحه بادلي. الحلقة الصوتية تخزن الأصوات والكلمات المنطوقة. شكرا لكم.')
assert(ar('الحلقة الصوتية تخزن الأصوات')?.said.includes('الحلقة'))
assert.equal(makeSourceFinder('')('Anything at all here'), null)

// A long lecture: 100 minutes of speech must not freeze the page.
const long = makeSourceFinder(Array.from({ length: 60 }, (_, i) => T.replace(/memory/g, `memory${i}`)).join(' '))
const t0 = performance.now(); long('The episodic buffer holds 4 chunks.'); const ms = performance.now() - t0
console.log(`one look-up in ${Math.round(T.length * 60 / 1000)}k characters: ${ms.toFixed(0)} ms`)
assert(ms < 300)
if (wrong) process.exit(1)
console.log('note source: all good')
