// Where a question about the class notes belongs after the notes change, and
// which request a new lecture answers (lib/groups.ts).
//   npx tsx scripts/test-group-asks.ts
import { askAnswered, placeAsk, sectionRefs } from '../lib/groups'
import { buildSheet, numberPoints, type Contribution } from '../lib/classSheet'

let bad = 0
const check = (ok: unknown, msg: string, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 400)}`}`); if (!ok) bad++ }

const A: Contribution = { id: 'A', sections: [{ heading: 'Memory', points: ['The loop holds sounds.', 'It was 1974.'] }, { heading: 'Limits', points: ['The executive is vague.'] }] }
const B: Contribution = { id: 'B', sections: [{ heading: 'Baddeley', points: ['Speech goes in the loop.', 'It was 1947.'] }] }
const sheet = (cs: Contribution[], g: Parameters<typeof buildSheet>[1]) => { const pts = numberPoints(cs); const s = buildSheet(pts, g); return { s, refs: sectionRefs(s, pts) } }

const alone = sheet([A], null)
check(alone.refs.length === alone.s.length && alone.refs[0].join() === 'A:0,A:1', 'every section has its points', alone.refs)
const asked = alone.refs[0]
// Combined, with the order of the parts turned round.
const both = sheet([A, B], { sections: [{ heading_from: 3, groups: [[3]] }, { heading_from: 1, groups: [[1, 4], [2, 5]] }] })
check(placeAsk(both.refs, asked) === 1, 'the question moves with its part', both.refs)
check(both.refs[1].includes('B:1'), 'a wording shown as disagreeing counts too', both.refs)
check(placeAsk(sheet([B], null).refs, asked) === null, 'notes taken back: it belongs nowhere')
check(placeAsk(sheet([B], null).refs, both.refs[1]) === 0, 'asked about combined notes: still placed by who is left')
check(placeAsk([], asked) === null && placeAsk(alone.refs, []) === null, 'empty is nowhere')

const open = [{ title: 'The memory one' }, { title: 'Statistics: t-tests' }]
check(askAnswered([open[0]], 'Cognitive Psychology') === open[0], 'the only request that day')
check(askAnswered(open, 'Statistics week 4') === open[1], 'two that day: the name decides')
check(askAnswered(open, 'Biology') === null, 'two that day and no clue: neither')
check(askAnswered([open[0], { title: 'Memory again' }], 'Memory') === null, 'a tie is not an answer')
check(askAnswered([], 'Memory') === null, 'none open')
console.log(bad ? `${bad} FAILED` : 'ALL PASSED')
process.exitCode = bad ? 1 : 0
