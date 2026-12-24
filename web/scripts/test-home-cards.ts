// npx tsx scripts/test-home-cards.ts   (from web/)
process.env.TZ = 'Europe/London'
import { chooseCards, nextClass, pickUp, usualClass, recapLecture, recapOf, type HomeLecture, type PastLecture } from '../lib/homeCards'
import type { ClassEntry } from '../lib/classNow'

let bad = 0, n = 0
const eq = (got: unknown, want: unknown, what: string) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${what}\n   got ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`) } }
const H = 3_600_000, none = { classIn: null, recap: false, dueIn: null, suggestion: false, pickUp: false }

eq(chooseCards(none), [], 'nothing waiting: nothing shown')
eq(chooseCards({ classIn: H, recap: true, dueIn: 0, suggestion: true, pickUp: true }), ['recap', 'dates'], 'everything waiting: two')
eq(chooseCards({ ...none, classIn: H, dueIn: 2, pickUp: true }), ['class', 'dates'], 'class soon')
eq(chooseCards({ ...none, classIn: -H / 2 }), ['class'], 'class on now')
eq(chooseCards({ ...none, classIn: 10 * H, dueIn: 2, pickUp: true }), ['dates', 'pick_up'], 'a class tomorrow waits behind')
eq(chooseCards({ ...none, classIn: 10 * H, dueIn: 30, pickUp: true }), ['pick_up', 'class'], 'something due next month waits longest')
eq(chooseCards({ ...none, dueIn: -3 }), ['dates'], 'late work still shows'); eq(chooseCards({ ...none, suggestion: true, dueIn: 30 }), ['dates'], 'dates never twice')
for (let i = 0; i < 96; i++) {
  const got = chooseCards({ classIn: [null, H, 9 * H][i % 3], recap: !!(i & 1), dueIn: [null, -1, 3, 40][(i >> 1) % 4], suggestion: !!(i & 8), pickUp: !!(i & 16) })
  eq([got.length <= 2, new Set(got).size === got.length], [true, true], `never more than two, never the same twice (${i})`)
}

const now = Date.parse('2027-01-18T08:30:00Z')   // Monday 08:30
const c = (id: string, s: string, e: string | null = null) => ({ id, uid: id, title: id, module: null, location: null, starts_at: s, ends_at: e }) as ClassEntry
eq(nextClass([c('far', '2027-01-20T09:00:00Z'), c('b', '2027-01-18T14:00:00Z'), c('a', '2027-01-18T10:00:00Z')], now)?.id, 'a', 'the soonest'); eq(nextClass([c('far', '2027-01-20T09:00:00Z')], now), null, 'two days away is not next')
eq(nextClass([c('on', '2027-01-18T08:00:00Z', '2027-01-18T09:00:00Z'), c('a', '2027-01-18T10:00:00Z')], now)?.id, 'on', 'on now'); eq(nextClass([c('gone', '2027-01-18T07:00:00Z', '2027-01-18T08:00:00Z')], now), null, 'finished')

const L = (id: string, daysAgo: number, o: Partial<HomeLecture> = {}): HomeLecture => ({ id, name: null, subject: 'Memory', started_at: new Date(now - daysAgo * 24 * H).toISOString(), ended_at: new Date(now - daysAgo * 24 * H + H).toISOString(), hasNotes: true, chars: 9000, newWords: 0, ...o })
const o = { now, opened: new Set<string>(), dismissed: new Set<string>(), wordsShownElsewhere: false }
const p = (ls: HomeLecture[], x = {}) => { const r = pickUp(ls, { ...o, ...x }); return r && [r.lecture.id, r.reason] }
eq(p([L('old', 3), L('new', 1)]), ['new', 'unopened'], 'the newest'); eq(p([L('a', 1, { hasNotes: false })]), ['a', 'notes'], 'no notes yet')
eq(p([L('new', 1), L('old', 3, { hasNotes: false })], { opened: new Set(['new']) }), ['old', 'notes'], 'the newest one with something left')
eq(p([L('a', 1, { newWords: 4 })], { opened: new Set(['a']) }), ['a', 'words'], 'words left'); eq(p([L('a', 1, { newWords: 4 })], { opened: new Set(['a']), wordsShownElsewhere: true }), null, 'words are already on Home')
eq(p([L('a', 1)], { dismissed: new Set(['pick:a']) }), null, 'not now is respected'); eq(p([L('a', 1, { ended_at: null })]), null, 'still being recorded'); eq(p([L('a', 20)]), null, 'too long ago to nag about'); eq(p([L('t', 0.1, { chars: 200, hasNotes: false })]), null, 'a quick test'); eq(p([]), null, 'no lectures')

const S = (subject: string | null, iso: string, mins = 50): PastLecture => ({ id: iso + subject, name: null, subject, started_at: iso, ended_at: new Date(Date.parse(iso) + mins * 60_000).toISOString() })
const habit = [S('Memory', '2027-01-11T10:03:00Z'), S('memory lecture', '2027-01-04T09:58:00Z'), S('Stats', '2027-01-11T14:00:00Z')]
eq(usualClass(habit, now)?.module, 'Memory', 'recorded at ten on two Mondays'); eq(new Date(usualClass(habit, now)!.startsAt).getHours(), 10, 'at about ten')
eq(usualClass(habit.slice(0, 1), now), null, 'once is not a habit'); eq(usualClass(habit, now + 24 * H), null, 'not on a Tuesday'); eq(usualClass(habit, now - 3 * H), null, 'not at half past five in the morning'); eq(usualClass(habit, now + 4 * H), null, 'not after it has started')
eq(usualClass([S('Memory', '2027-01-11T10:00:00Z', 1), S('Memory', '2027-01-04T10:00:00Z', 1)], now), null, 'one-minute tests are not classes'); eq(usualClass([S('Memory', '2027-01-11T10:00:00Z'), S('Memory', '2027-01-11T10:20:00Z')], now), null, 'twice in one day is once')
eq(usualClass([S('Memory', '2026-11-02T10:00:00Z'), S('Memory', '2026-11-09T10:00:00Z')], now), null, 'last term')

eq(recapLecture(habit, 'Memory', now, null)?.started_at, '2027-01-11T10:03:00Z', 'last week’s lecture'); eq(recapLecture(habit, 'Memory', now, 3), null, 'outside what free keeps open'); eq(recapLecture(habit, 'Memory', now, 7)?.subject, 'Memory', 'just inside seven days'); eq(recapLecture(habit, 'Ethics', now, null), null, 'no lecture of that module')

const T = 'Baddeley and Hitch proposed the working memory model in 1974. The phonological loop holds sounds and spoken words.'
const notes = JSON.stringify({ v: 1, by: 'server', sections: [{ heading: 'Model', points: ['Baddeley and Hitch proposed the working memory model in 1999.', 'The phonological loop holds sounds and spoken words.'] }, { heading: 'Nothing', points: [] }] })
eq(recapOf(null, notes, T), [{ heading: 'Model', points: ['The phonological loop holds sounds and spoken words.'] }], 'the first point the lecturer really said')
eq(recapOf({ v: 1, sections: [{ heading: 'Mine', points: ['', 'My own line 1999', 'more'] }] }, notes, T), [{ heading: 'Mine', points: ['My own line 1999'] }], 'the student’s own version wins, untouched')
eq([recapOf(null, null, T), recapOf({ v: 1, sections: 'x' }, 'not json', null), recapOf({}, null, null)], [[], [], []], 'nothing to recap')

console.log(bad ? `${bad} of ${n} failed` : `${n} checks passed`); process.exit(bad ? 1 : 0)
