import assert from 'node:assert/strict'
import { lockingSoon } from '../lib/lockingSoon'
const H = 3_600_000, now = new Date(2027, 0, 5, 12).getTime()
const s = (id: string, hoursAgo: number, mins: number, name: string | null = id) => ({
  id, name, subject: 'Law', started_at: new Date(now - hoursAgo * H).toISOString(), ended_at: new Date(now - hoursAgo * H + mins * 60_000).toISOString() })
assert.equal(lockingSoon([], 3, now), null)
assert.equal(lockingSoon([s('new', 20, 50)], 3, now), null, 'two days left')
assert.equal(lockingSoon([s('gone', 73, 50)], 3, now), null, 'already locked')
assert.equal(lockingSoon([s('test', 60, 2)], 3, now), null, 'a two minute test')
assert.equal(lockingSoon([{ ...s('open', 60, 50), ended_at: null }], 3, now), null)
assert.deepEqual(lockingSoon([s('a', 50, 50), s('b', 70, 50)], 3, now), { id: 'b', name: 'b', when: 'today' })
assert.deepEqual(lockingSoon([s('a', 50, 50)], 3, now), { id: 'a', name: 'a', when: 'tomorrow' })
assert.equal(lockingSoon([s('a', 60, 50)], 7, now), null, 'older accounts keep 7 days')
assert.equal(lockingSoon([s('a', 60, 50, null)], 3, now)?.name, 'Your Law lecture')
console.log('ALL PASSED')
