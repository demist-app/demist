// npx tsx scripts/test-note-edits.ts
// A student's typing must survive everything: a save that fails, an answer
// that is lost, a tab closed mid-word, two tabs open at once. Runs the real
// saving code against a pretend database that behaves like note_edits.
import assert from 'node:assert/strict'
import { noteEditStore, readEdit, sameTime, tidy, type DraftStore, type EditBackend, type EditRow } from '../lib/noteEdits'
import { groundedNotes, parseNotes, type NotesSection } from '../lib/lectureNotes'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
type Mode = 'ok' | 'fail' | 'lost'       // lost: written, but the answer never came back
function world() {
  const w = { row: null as EditRow | null, mode: 'ok' as Mode, draft: null as string | null, writes: 0, delay: 1, reads: 0 }
  const write = async (allowed: () => boolean, apply: () => void) => {
    await sleep(w.delay)
    if (w.mode === 'fail') return 'failed' as const
    if (!allowed()) return 'clash' as const
    apply(); w.writes++
    return w.mode === 'lost' ? 'failed' as const : 'ok' as const
  }
  const same = (base: string) => !!w.row && sameTime(w.row.updated_at, base)
  // As Postgres gives it back: another spelling of the same moment.
  const at = (stamp: string) => stamp.replace(/\.?0*Z/, '+00:00')
  const db: EditBackend = {
    async read() { w.reads++; await sleep(1); return w.mode === 'fail' ? { row: null, failed: true } : { row: w.row && structuredClone(w.row), failed: false } },
    insert: (doc, stamp) => write(() => !w.row, () => { w.row = { doc: structuredClone(doc), updated_at: at(stamp) } }),
    update: (doc, stamp, base) => write(() => same(base), () => { w.row = { doc: structuredClone(doc), updated_at: at(stamp) } }),
    remove: base => write(() => same(base), () => { w.row = null }),
  }
  const drafts: DraftStore = { get: () => w.draft, set: v => { w.draft = v; return true }, clear: () => { w.draft = null } }
  const tab = () => noteEditStore(db, drafts, { waitMs: 5, retryMs: 15 })
  const kept = () => readEdit(w.row?.doc)
  return { w, db, tab, kept }
}
const ORIGINAL: NotesSection[] = [{ heading: 'Working memory', points: ['Baddeley and Hitch proposed the model in 1974.', 'The loop holds sounds.'] }]
const plus = (line: string, s = ORIGINAL): NotesSection[] => [{ ...s[0], points: [...s[0].points, line] }]
const tests: [string, () => Promise<void>][] = [
  ['the student’s own lines are never checked against the transcript', async () => {
    const mine = ['ask Priya', 'See Craik 1972 for the other view, 5-7 items', 'x', 'The loop holds sounds']
    const doc = { v: 1, sections: [{ heading: 'My own', points: mine }] }
    // The road the made notes take would throw most of them away.
    const old = groundedNotes(parseNotes(JSON.stringify({ ...doc, by: 'server' }))!, 'The loop holds sounds, that is all I said today.')
    assert(old.flatMap(s => s.points).length < mine.length)
    assert.deepEqual(readEdit(doc)![0].points, mine)
  }],
  ['tidy keeps short lines and lone headings, drops blanks and broken characters', async () => {
    assert.deepEqual(tidy([{ heading: ' A\n b ', points: ['', '  ', 'a', 'half \uD83D emoji 🧠', 'nul\u0000l'] }, { heading: '', points: [' '] }, { heading: 'Alone', points: [] }]),
      [{ heading: 'A b', points: ['a', 'half emoji 🧠', 'nul l'] }, { heading: 'Alone', points: [] }])
    assert.equal(readEdit(null), null); assert.equal(readEdit({ v: 2, sections: [] }), null); assert.equal(readEdit('x'), null)
    assert.deepEqual(readEdit({ v: 1, sections: [] }), [])
    assert.deepEqual(readEdit({ v: 1, sections: [null, { heading: 3, points: [1, 'ok'] }] }), [{ heading: '', points: ['ok'] }])
  }],
  ['saves after a pause, and comes back in a new tab', async () => {
    const { w, tab, kept } = world(); const a = tab(); await a.load()
    a.change(plus('m'), ORIGINAL); a.change(plus('mine'), ORIGINAL)
    assert.equal(a.state().status, 'unsaved'); assert(w.draft?.includes('mine'), 'held on the device at once')
    await sleep(60)
    assert.equal(a.state().status, 'saved'); assert.equal(w.writes, 1); assert.equal(w.draft, null)
    assert.deepEqual(kept(), plus('mine'))
    const b = tab(); await b.load(); assert.deepEqual(b.state().sections, plus('mine'))
  }],
  ['opening and closing without a change saves nothing', async () => {
    const { w, tab } = world(); const a = tab(); await a.load()
    a.change(plus('x'), ORIGINAL); a.change(ORIGINAL, ORIGINAL); assert(await a.flush())
    await sleep(20); assert.equal(w.row, null); assert.equal(a.state().sections, null)
  }],
  ['typing while a save is on its way is saved too', async () => {
    const { w, tab, kept } = world(); w.delay = 20; const a = tab(); await a.load()
    a.change(plus('one'), ORIGINAL); await sleep(12); assert.equal(a.state().status, 'saving')
    a.change(plus('one two'), ORIGINAL); await sleep(90)
    assert.equal(a.state().status, 'saved'); assert.deepEqual(kept(), plus('one two')); assert.equal(w.draft, null)
  }],
  ['a failed save says so, keeps the typing, and tries again by itself', async () => {
    const { w, tab, kept } = world(); const a = tab(); await a.load(); w.mode = 'fail'
    a.change(plus('mine'), ORIGINAL); assert.equal(await a.flush(), false)
    assert.equal(a.state().status, 'failed'); assert(w.draft?.includes('mine'))
    w.mode = 'ok'; await sleep(60)
    assert.equal(a.state().status, 'saved'); assert.deepEqual(kept(), plus('mine'))
  }],
  ['a save whose answer was lost is not mistaken for another tab', async () => {
    const { w, db, kept } = world()
    const a = noteEditStore(db, { get: () => null, set: () => true, clear: () => {} }, { waitMs: 1, retryMs: 1e6 }); await a.load(); w.mode = 'lost'
    a.change(plus('one'), ORIGINAL); await sleep(60); assert.deepEqual(kept(), plus('one')); assert.equal(a.state().status, 'failed')
    a.change(plus('one two'), ORIGINAL); w.mode = 'ok'; assert(await a.flush())
    assert.deepEqual(kept(), plus('one two'))
    // And the same again on a row that is already there.
    w.mode = 'lost'; a.change(plus('three'), ORIGINAL); await a.flush(); w.mode = 'ok'
    a.change(plus('four'), ORIGINAL); assert(await a.flush()); assert.deepEqual(kept(), plus('four'))
  }],
  ['lost answer, then typed back to the original: the saved change is undone', async () => {
    const { w, tab, kept } = world(); const a = tab(); await a.load(); w.mode = 'lost'
    a.change(plus('oops'), ORIGINAL); await a.flush(); w.mode = 'ok'
    a.change(ORIGINAL, ORIGINAL); assert(await a.flush()); assert.deepEqual(kept(), ORIGINAL)
  }],
  ['tab closed mid-word: the next visit has the typing and saves it', async () => {
    const { w, db, tab, kept } = world()
    const dead = noteEditStore(db, { get: () => w.draft, set: v => { w.draft = v; return true }, clear: () => {} }, { waitMs: 1e6 })
    await dead.load(); dead.change(plus('half a wo'), ORIGINAL)
    const b = tab(); await b.load(); assert.deepEqual(b.state().sections, plus('half a wo'))
    await sleep(30); assert.deepEqual(kept(), plus('half a wo')); assert.equal(w.draft, null)
  }],
  ['tab closed while a save was on its way: still ours', async () => {
    const { w, tab } = world(); w.delay = 20; const a = tab(); await a.load()
    a.change(plus('one'), ORIGINAL); await sleep(12); a.change(plus('one more'), ORIGINAL)
    const draft = w.draft; await sleep(15)                 // the first save lands after the tab has gone
    const w2 = world(); w2.w.row = structuredClone(w.row); w2.w.draft = draft
    const b = w2.tab(); await b.load(); await sleep(150)
    assert.equal(b.state().status, 'saved'); assert.deepEqual(w2.kept(), plus('one more'))
  }],
  ['two tabs: the second is told, and nothing is overwritten', async () => {
    const { w, tab, kept } = world(); const a = tab(), b = tab(); await a.load(); await b.load()
    a.change(plus('from A'), ORIGINAL); await a.flush()
    b.change(plus('from B'), ORIGINAL); assert.equal(await b.flush(), false)
    assert.equal(b.state().status, 'conflict'); assert.deepEqual(b.state().theirs, plus('from A'))
    assert.deepEqual(kept(), plus('from A'))
    b.change(plus('from B, more'), ORIGINAL); await sleep(30)
    assert.deepEqual(kept(), plus('from A'), 'typing on does not sneak past'); assert(w.draft?.includes('from B, more'))
    await b.settle('mine'); assert.deepEqual(kept(), plus('from B, more')); assert.equal(b.state().status, 'saved')
    a.change(plus('A again'), ORIGINAL); await a.flush(); assert.equal(a.state().status, 'conflict')
    await a.settle('theirs'); assert.deepEqual(a.state().sections, plus('from B, more')); assert.deepEqual(kept(), plus('from B, more'))
    a.change(plus('fine now'), ORIGINAL); assert(await a.flush())
  }],
  ['an old draft does not overwrite a newer version', async () => {
    const { w, tab, kept } = world(); const a = tab(); await a.load(); a.change(plus('v1'), ORIGINAL); await a.flush()
    w.draft = JSON.stringify({ sections: plus('old typing'), base: null, stamps: [] })
    const b = tab(); await b.load(); await sleep(20)
    assert.equal(b.state().status, 'conflict'); assert.deepEqual(kept(), plus('v1')); assert.deepEqual(b.state().sections, plus('old typing'))
  }],
  ['a quiet tab picks up the other tab’s changes; a busy one does not lose its own', async () => {
    const { tab } = world(); const a = tab(), b = tab(); await a.load(); await b.load()
    a.change(plus('A'), ORIGINAL); await a.flush(); await b.refresh(); assert.deepEqual(b.state().sections, plus('A'))
    b.change(plus('B'), ORIGINAL); assert(await b.flush())
    a.change(plus('typing'), ORIGINAL); await a.refresh(); assert.deepEqual(a.state().sections, plus('typing'))
  }],
  ['back to the original removes the version, and editing can start again', async () => {
    const { w, tab, kept } = world(); const a = tab(); await a.load()
    a.change(plus('x'), ORIGINAL); await a.flush(); a.change(plus('y'), ORIGINAL)
    assert(await a.revert()); await sleep(30)
    assert.equal(w.row, null); assert.equal(w.draft, null); assert.equal(a.state().sections, null)
    a.change(plus('z'), ORIGINAL); assert(await a.flush()); assert.deepEqual(kept(), plus('z'))
  }],
  ['back to the original: failing says so, and another tab’s newer version is not thrown away', async () => {
    const { w, tab, kept } = world(); const a = tab(); await a.load(); a.change(plus('x'), ORIGINAL); await a.flush()
    w.mode = 'fail'; assert.equal(await a.revert(), false); assert.deepEqual(a.state().sections, plus('x')); w.mode = 'ok'
    const b = tab(); await b.load(); b.change(plus('newer'), ORIGINAL); await b.flush()
    assert.equal(await a.revert(), false); assert.equal(a.state().status, 'conflict'); assert.deepEqual(kept(), plus('newer'))
    // It goes while we are deciding: asked again rather than guessed.
    await b.revert(); await a.settle('mine'); assert.equal(a.state().status, 'conflict'); await a.settle('mine'); assert.deepEqual(kept(), plus('x'))
  }],
  ['the other tab went back to the original', async () => {
    const { tab, kept } = world(); const a = tab(); await a.load(); a.change(plus('x'), ORIGINAL); await a.flush()
    const b = tab(); await b.load(); await b.revert()
    a.change(plus('x y'), ORIGINAL); await a.flush(); assert.equal(a.state().status, 'conflict'); assert.equal(a.state().theirs, null)
    await a.settle('mine'); assert.deepEqual(kept(), plus('x y'))
  }],
  ['everything deleted is kept as empty, not read as unchanged', async () => {
    const { tab, kept } = world(); const a = tab(); await a.load(); a.change([], ORIGINAL); assert(await a.flush())
    assert.deepEqual(kept(), []); const b = tab(); await b.load(); assert.deepEqual(b.state().sections, [])
  }],
  ['too long is said plainly and not retried for ever', async () => {
    const { w, tab } = world(); const a = tab(); await a.load(); a.change(plus('é'.repeat(200_000)), ORIGINAL)
    assert.equal(await a.flush(), false); assert.equal(a.state().status, 'too_long'); await sleep(40); assert.equal(w.writes, 0)
    a.change(plus('short'), ORIGINAL); assert(await a.flush())
  }],
  ['a version that will not load is not mistaken for none', async () => {
    const { w, tab } = world(); w.mode = 'fail'; const a = tab(); await a.load(); assert.equal(a.state().phase, 'failed')
    a.change(plus('x'), ORIGINAL); assert.equal(a.state().sections, null)
    w.mode = 'ok'; await a.refresh(); assert.equal(a.state().phase, 'ready')
  }],
  ['a slow look for newer changes does not put old text back', async () => {
    for (const other of [false, true]) {
      const { w, db, kept } = world(); let slow = false, go = () => {}
      const held: EditBackend = { ...db, async read() { const r = await db.read(); if (slow) { slow = false; await new Promise<void>(d => { go = d }) } return r } }
      const a = noteEditStore(held, { get: () => null, set: () => true, clear: () => {} }, { waitMs: 1e6 }); await a.load()
      a.change(plus('first'), ORIGINAL); assert(await a.flush())
      slow = true; const looking = a.refresh(); await sleep(20)
      if (other) w.row = { doc: { v: 1, sections: plus('from B') }, updated_at: '2030-01-01T00:00:00.000001Z' }
      a.change(plus('second'), ORIGINAL); assert.equal(await a.flush(), !other)
      go(); await looking
      assert.deepEqual(a.state().sections, plus('second')); assert.equal(a.state().status, other ? 'conflict' : 'saved')
      assert.deepEqual(kept(), plus(other ? 'from B' : 'second'))
    }
  }],
  ['3,000 random goings-on in two tabs: nobody replaces a version they were not shown', async () => {
    let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n }
    // Two saves in one millisecond draw the same three digits once in 1,000,
    // which 3,000 goings-on do reach. Counting instead keeps them apart.
    let n = 0; Math.random = () => (n++ % 1000) / 1000
    const { w, db } = world()
    const key = (doc: unknown) => JSON.stringify(readEdit(doc))
    const shown = [new Set<string>(), new Set<string>()]
    let replaced = 0, saved = 0, conflicts = 0
    const tabs = shown.map((mine, who) => {
      let draft: string | null = null
      const watched: EditBackend = { ...db, async update(doc, stamp, base) {
        const before = w.row && key(w.row.doc), result = await db.update(doc, stamp, base)
        if (w.row && sameTime(w.row.updated_at, stamp)) { replaced++; assert(mine.has(before!), `tab ${who} replaced ${before}`); mine.add(key(doc)) }
        return result
      }, async insert(doc, stamp) { mine.add(key(doc)); return db.insert(doc, stamp) } }
      const t = noteEditStore(watched, { get: () => draft, set: v => { draft = v; return true }, clear: () => { draft = null } }, { waitMs: 2, retryMs: 3 })
      t.subscribe(() => { const s = t.state(); for (const x of [s.sections, s.theirs]) if (x) mine.add(JSON.stringify(tidy(x))) })
      return t
    })
    for (const t of tabs) await t.load()
    for (let i = 0; i < 3000; i++) {
      const who = rnd(2), t = tabs[who]
      w.mode = (['ok', 'ok', 'fail', 'lost'] as Mode[])[rnd(4)]
      const act = rnd(8)
      if (act < 4) t.change(plus(`${who}:${i}`), ORIGINAL)
      else if (act === 4) { if (await t.flush()) { saved++; const s = t.state(); if (s.status === 'saved') assert(shown[who].has(JSON.stringify(s.sections))) } }
      else if (act === 5) await t.refresh()
      else if (act === 6) { if (t.state().status === 'conflict') { conflicts++; await t.settle(rnd(2) ? 'mine' : 'theirs') } }
      else await sleep(rnd(5))
    }
    // When everything settles, both show what is kept.
    w.mode = 'ok'
    for (const t of tabs) { await t.flush(); for (let i = 0; i < 3 && t.state().status === 'conflict'; i++) await t.settle('mine') }
    await tabs[1].refresh()
    assert.equal(key(w.row!.doc), JSON.stringify(tabs[1].state().sections))
    console.log(`     (${replaced} versions replaced, ${saved} clean saves, ${conflicts} questions asked)`)
    assert(replaced > 200 && conflicts > 20)
  }],
]
async function main() {
  let bad = 0
  for (const [name, run] of tests) {
    try { await run(); console.log('PASS', name) } catch (e) { bad++; console.log('FAIL', name, '\n    ', (e as Error).message.split('\n').slice(0, 12).join('\n     ')) }
  }
  console.log(bad ? `${bad} failed` : `all ${tests.length} passed`)
  process.exit(bad ? 1 : 0)
}
void main()
