// What goes on "Worth another look", and in what order (lib/weakSpots.ts).
//   npx tsx scripts/test-weak-spots.ts
import { inOrder, moments, weakItem, weakWords, type Mark } from '../lib/weakSpots'

let bad = 0
const check = (ok: unknown, msg: string, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 400)}`}`); if (!ok) bad++ }
const T0 = Date.parse('2026-12-01T10:00:00Z'), MIN = 60_000, H = 60 * MIN, D = 24 * H
const iso = (t: number) => new Date(T0 + t).toISOString()
const words = (...r: [number, number][]) => weakWords(r.map(([at, grade]) => ({ term_id: 'w', grade, reviewed_at: iso(at) }))).get('w')

check(!words([0, 2], [D, 3]), 'never hard: not on the list')
check(words([0, 1])?.times === 1, 'Hard puts it on')
check(words([0, 0], [2 * MIN, 0], [5 * MIN, 0], [7 * MIN, 2])?.times === 1, 'Again three times then Good in one sitting: on, once')
check(!words([0, 0], [7 * MIN, 2], [D, 2]), 'Good the next day takes it off')
check(!words([0, 0], [MIN, 3]), 'Easy, or "I\'ve got this now", takes it off at once')
check(words([0, 0], [MIN, 3], [3 * D, 0])?.times === 1, 'back on when it goes wrong again, counted from there')
check(words([0, 0], [2 * D, 1], [4 * D, 0])?.times === 3, 'three different days is three times')
check(words([4 * D, 0], [0, 3])?.times === 1, 'the order rows arrive in does not matter')
check(words([0, 0], [11 * H, 2])?.times === 1 && !words([0, 0], [13 * H, 2]), 'Good has to be a night later')

check(weakItem({ seen: 3, right: 1, last: 'wrong' }, iso(0))?.times === 2, 'a question answered wrong twice')
check(weakItem({ seen: 3, right: 1, last: 'right' }, iso(0)) === null && weakItem({}, iso(0)) === null && weakItem(null, iso(0)) === null, 'right last time, never answered, no stats')
check(weakItem({ last: 'wrong' }, iso(0))?.times === 1, 'counts missing: still once')

const mark = (id: string, session_id: string, min: number): Mark => ({ id, session_id, at_ms: min * MIN, transcript_offset: min * 100, created_at: iso(min * MIN) })
const m = moments([mark('c', 's1', 30), mark('a', 's1', 10), mark('b', 's1', 11), mark('d', 's2', 11)])
check(m.length === 3 && m[0].ids.join() === 'a,b' && m[0].times === 2 && m[0].offset === 1100, 'close marks are one moment, other lectures are not', m)
check(moments([]).length === 0, 'none')

const now = T0
const list = inOrder([{ id: 'october', times: 9, last: now - 50 * D }, { id: 'once', times: 1, last: now - D }, { id: 'often', times: 3, last: now - 10 * D }, { id: 'newer', times: 1, last: now - H }], now)
check(list.map(x => x.id).join() === 'often,newer,once,october', 'recent first, then how often, then newest', list.map(x => x.id))
console.log(bad ? `${bad} FAILED` : 'ALL PASSED')
process.exitCode = bad ? 1 : 0
