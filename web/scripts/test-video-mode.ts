// cd web && node_modules/.bin/jiti scripts/test-video-mode.ts
// Pausing and rewinding an online lecture. The rule being tested: a rewind is
// mostly removed, and a lecturer repeating themselves never is.
import assert from 'node:assert/strict'
import { PauseWatcher, PAUSE_AFTER_MS, RewindFilter } from '../lib/videoMode'

// ── Pausing ──
{
  const w = new PauseWatcher()
  let t = 0
  const run = (peak: number, ms: number) => { const from = w.paused; for (let i = 0; i < ms / 250; i++) w.level(peak, t += 250); return [from, w.paused] }
  assert.deepEqual(run(0, 60_000), [false, false], 'nothing has played yet, so nothing is paused')
  run(0.2, 5000); assert.deepEqual(run(0, PAUSE_AFTER_MS - 1000), [false, false], 'a short gap')
  assert.deepEqual(run(0, 2000), [false, true], 'paused')
  w.level(0.3, t += 250); assert.equal(w.paused, true, 'one chime is not the lecture')
  run(0, 3000); assert.equal(w.paused, true)
  assert.deepEqual(run(0.2, 500), [true, false], 'back within half a second')
  assert.deepEqual(run(0.006, 120_000), [false, false], 'a quiet room is not a pause')
  assert.equal(w.pauses, 1)
  // No readings at all while the tab is silent.
  assert.equal(w.tick(t += 9000), true); assert.equal(w.paused, true)
}

// ── A lecture to rewind ──
let seed = 1
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const LECTURE = `Right then, today we are going to look at how the heart moves blood around the body and why pressure matters so much more than people expect. The heart is really two pumps sitting side by side, and each one has a small chamber that fills and a larger chamber that pushes. On the right the blood arrives from the body with very little oxygen left in it, and it goes out to the lungs at a fairly low pressure. On the left it comes back from the lungs full of oxygen and has to be sent all the way round, so the wall there is about three times thicker. Now the valves are completely passive, which surprises people. Nothing tells a valve to open. It opens because the pressure behind it is higher than the pressure in front, and it closes the moment that flips over. So if you can draw the pressure curves you can work out every valve event without memorising anything at all. Let us do that together on the board. Start with the ventricle relaxed and filling, with the mitral valve open. Pressure in the atrium is a tiny bit higher, so blood drifts down. Then the atrium squeezes and tops it up by perhaps twenty percent. The ventricle starts to contract, its pressure climbs past the atrium, and the mitral valve shuts, which gives you the first heart sound. For a short while every valve is closed and the volume cannot change even though the pressure is shooting up. We call that isovolumetric contraction, and examiners love it. When the pressure passes the aorta, about eighty millimetres of mercury, the aortic valve opens and blood is thrown out. Roughly seventy millilitres leaves with each beat in a resting adult, and that figure is the stroke volume. Multiply it by the heart rate and you get cardiac output, usually close to five litres a minute. Athletes manage far more because their stroke volume is larger, not because the heart beats faster at rest. Then relaxation begins, the pressure falls below the aorta, and the aortic valve closes with the second sound. There is another short period with everything shut, and finally the ventricle drops below the atrium and we are back where we started. Murmurs are simply turbulence. A narrow valve makes noise when it should be open, and a leaky one makes noise when it should be shut. Timing therefore tells you which valve is at fault before you ever see a scan. Next week we will add the electrical side, so please bring the trace from the practical class with you.`
const SWAP: Record<string, string> = { ventricle: 'ventricles', mitral: 'mitre', atrium: 'atria', aorta: 'order', valve: 'valves', pressure: 'pressures', isovolumetric: 'ISO volumetric', blood: 'flood', eighty: '80', twenty: '20', five: '5' }
// The same sound comes back with some words heard differently, dropped or doubled.
const mishear = (words: string[], rate: number) => words.flatMap(w => {
  if (rnd() >= rate) return [w]
  const k = w.toLowerCase().replace(/[^a-z]/g, ''), r = rnd()
  return SWAP[k] ? [SWAP[k]] : r < 0.4 ? [] : r < 0.6 ? [w, 'the'] : [`${w.slice(0, -1)}ed`]
})
// Browser pieces are cut every few seconds wherever that falls; the desktop cuts at pauses.
function pieces(words: string[], browser: boolean, rate: number): string[] {
  const out: string[] = []
  for (let i = 0; i < words.length;) {
    let n = browser ? 10 + Math.floor(rnd() * 6) : 18 + Math.floor(rnd() * 25)
    if (!browser) { const stop = words.slice(i, i + n).findLastIndex(w => /[.,]$/.test(w)); if (stop > 8) n = stop + 1 }
    let t = mishear(words.slice(i, i + n), rate).join(' ')
    if (browser && t && !/[.?!]$/.test(t)) t = t.replace(/,$/, '') + (rnd() < 0.5 ? '.' : '')
    if (t) out.push(browser ? t[0].toUpperCase() + t.slice(1) : t)
    i += n
  }
  return out
}
const W = LECTURE.split(/\s+/)
const size = (xs: string[]) => xs.join(' ').split(/\s+/).filter(Boolean).length

// Played straight through, every setting, not one word goes.
let clean = 0
for (seed = 1; seed < 200; seed++) { const s = seed; const p = pieces(W, s % 2 === 0, 0.08); const f = new RewindFilter(); for (const x of p) assert.equal(f.next(x), x, 'a straight run lost words'); seed = s; clean++ }

// Rewinds of every length, landing anywhere, heard slightly differently.
const report: string[] = []
for (const browser of [true, false]) for (const back of [25, 60, 120, 300]) {
  let dup = 0, removed = 0, fresh = 0, lost = 0
  for (let s = 1; s <= 150; s++) {
    seed = s * 7919
    const stop = back + 40 + Math.floor(rnd() * (W.length - back - 100))
    const f = new RewindFilter()
    for (const x of pieces(W.slice(0, stop), browser, 0.06)) f.next(x)
    // Again from the landing point, then on into what has not been heard.
    const again = pieces(W.slice(stop - back, stop), browser, 0.06), after = pieces(W.slice(stop, stop + 60), browser, 0.06)
    // The join falls inside one piece, as it does in life.
    const fresh1 = after.shift() ?? '', joint = `${again.pop() ?? ''} ${fresh1}`.trim()
    const a = again.map(x => f.next(x)), j = f.next(joint), b = after.map(x => f.next(x))
    dup += size(again); removed += size(again) - size(a.filter(Boolean))
    fresh += size(after); lost += size(after) - size(b.filter(Boolean))
    fresh += size([fresh1]); lost += Math.max(0, size([fresh1]) - size([j].filter(Boolean)))
  }
  report.push(`${browser ? 'browser' : 'desktop'} back ${String(back).padStart(3)} words: ${Math.round(100 * removed / dup)}% of repeats removed, ${(100 * lost / fresh).toFixed(1)}% of new words lost`)
  assert(lost / fresh < 0.01, report.at(-1))
  if (back >= 120) assert(removed / dup > 0.6, report.at(-1))
}

// The words around the join, checked exactly.
{
  const f = new RewindFilter()
  for (const x of ['Now the valves are completely passive, which surprises people a great deal.', 'It opens because the pressure behind it is higher than the pressure in front, and it closes the']) f.next(x)
  assert.equal(f.next('pressure behind it is higher than the pressure in front and it closes the moment that flips over.'), 'moment that flips over.')
  assert.equal(f.next('So if you can draw the curves you can work out every event.'), 'So if you can draw the curves you can work out every event.')
}

// ── A lecturer repeating themselves ── every one of these must stay whole.
const said: [string, string[]][] = [
  ['a sentence twice', ['The mitral valve closes when ventricular pressure rises above the pressure in the atrium.', 'I will say that again.', 'The mitral valve closes when ventricular pressure rises above the pressure in the atrium.', 'And that is the first heart sound.']],
  ['twice in a row, no words between', ['A contract needs an offer, an acceptance, consideration and an intention to create legal relations.', 'A contract needs an offer, an acceptance, consideration and an intention to create legal relations.', 'Four things.']],
  ['dictated without its opening', ['So the test is that a duty of care is owed to persons so closely and directly affected by my act.', 'A duty of care is owed to persons so closely and directly affected by my act.', 'Write that down.']],
  ['part of a sentence, then on', ['The phonological loop holds sounds and spoken words for about two seconds before they fade away.', 'So again it holds sounds and spoken words for about two seconds, which is why long words are harder to remember.']],
  ['a long definition read twice', ['Osmosis is the net movement of water molecules from a region of higher water potential to a region of lower water potential through a partially permeable membrane.', 'Once more for the back.', 'Osmosis is the net movement of water molecules from a region of higher water potential to a region of lower water potential through a partially permeable membrane.', 'Good.']],
  ['a refrain', ['What is the pressure doing here, and which valve is open now?', 'It is rising, so the aortic valve is about to open.', 'What is the pressure doing here, and which valve is open now?', 'It is falling, so it shuts.', 'What is the pressure doing here, and which valve is open now?', 'Flat.']],
  ['short phrases', ['Very, very, very important.', 'Yes. Yes. Yes.', 'Very, very, very important.', 'Okay. Okay.']],
  ['a summary at the end', ['Stroke volume times heart rate gives you cardiac output, about five litres a minute.', 'Athletes have a larger stroke volume at rest.', 'To sum up, cardiac output is stroke volume times heart rate, and it is about five litres a minute at rest.']],
]
for (const [what, lines] of said) { const f = new RewindFilter(); for (const l of lines) assert.equal(f.next(l), l, `${what}: "${l}"`) }

// Rewound twice in a row, then skipped forward past anything heard.
{
  seed = 5
  const f = new RewindFilter(), first = pieces(W.slice(0, 250), true, 0.05)
  first.forEach(x => f.next(x))
  const kept1 = size(pieces(W.slice(90, 200), true, 0.05).map(x => f.next(x))), kept2 = size(pieces(W.slice(100, 250), true, 0.05).map(x => f.next(x)))
  assert(kept1 + kept2 < 130, `two rewinds left ${kept1 + kept2} of 260 words`)
  const far = pieces(W.slice(330, 400), true, 0).map(x => [x, f.next(x)])
  assert(far.slice(1).every(([a, b]) => a === b), 'skipping forward lost new words')
}
// Text it cannot split into words is left alone.
{ const f = new RewindFilter(); for (let i = 0; i < 3; i++) assert.equal(f.next('细胞膜控制物质进出。'), '细胞膜控制物质进出。') }
// A three-hour lecture does not slow the page down.
{
  const f = new RewindFilter(), t = Date.now(); let worst = 0
  for (let i = 0; i < 2100; i++) { const s = performance.now(); f.next(Array.from({ length: 13 }, (_, k) => `word${(i * 13 + k) * 7919 % 9000}`).join(' ')); worst = Math.max(worst, performance.now() - s) }
  report.push(`three hours in pieces: ${((Date.now() - t) / 2100).toFixed(1)}ms a piece, worst ${worst.toFixed(0)}ms`)
  assert(worst < 250, report.at(-1))
}
console.log(report.join('\n'))
console.log(`video mode: all passed (${clean} straight runs untouched, ${said.length} kinds of genuine repeat kept)`)
