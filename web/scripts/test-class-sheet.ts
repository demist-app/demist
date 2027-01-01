// Does combining several students' notes work? Made-up notes, labelled by hand
// with the fact each point records, so right and wrong can be counted.
//   npx tsx scripts/test-class-sheet.ts [effort ...]     (needs OPENAI_API_KEY)
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { buildSheet, numberPoints, groupingInput, GROUPING_SCHEMA, GROUPING_SYSTEM, type Contribution, type Grouping } from '../lib/classSheet'

type Raw = Record<string, Record<string, [string, string][]>>
const LECTURES: Record<string, { notes: Raw; conflicts: string[] }> = {
  memory: { conflicts: ['year', 'span'], notes: {
    A: { 'Working memory model': [
      ['year', 'Baddeley and Hitch proposed the working memory model in 1974.'],
      ['why', 'It was proposed because the older short-term store was too simple and passive.'],
      ['exec', 'The central executive directs attention and controls the other parts.'],
      ['loop', 'The phonological loop holds sounds and spoken words.']],
      'Evidence': [
      ['wordlen', 'Short words are remembered better than long words, which is the word length effect.'],
      ['kf', 'Patient KF had poor verbal memory but his visual memory was fine.']],
      'Limits': [['critexec', 'Critics say the central executive is vague and hard to test.']] },
    B: { 'Baddeley and Hitch': [
      ['year', 'The model came out in 1947, by Baddeley and Hitch.'],
      ['loop', 'Speech-based information is kept in the phonological loop.'],
      ['rehearse', 'Repeating words under your breath refreshes the loop and stops them fading.'],
      ['sketch', 'The visuospatial sketchpad stores images and where things are.'],
      ['span', 'The loop holds about 2 seconds of speech.']],
      'Studies': [
      ['dual', 'People can do a visual and a verbal task together, but two visual tasks at once are much harder.'],
      ['wordlen', 'Lists of long words are harder to recall because they take longer to say.']] },
    C: { 'Parts of the model': [
      ['exec', 'There is a boss part, the central executive, that decides what we pay attention to.'],
      ['execlimit', 'The central executive has very limited capacity and stores nothing itself.'],
      ['sketch', 'Pictures and spatial layout are handled by the visuospatial sketchpad.'],
      ['buffer', 'The episodic buffer was added in 2000 to link the parts with long-term memory.']],
      'Support for it': [
      ['kf', 'KF, who had brain damage, could remember things he saw but not things he heard, so there are separate stores.'],
      ['dual', 'Dual-task studies show two tasks using the same store interfere with each other.']] },
    D: { 'Working memory': [
      ['why', 'The multi-store view treated short-term memory as one box, and this model replaced that with an active system.'],
      ['span', 'Roughly 5 seconds of speech fits in the phonological loop.'],
      ['buffer', 'Baddeley later added a fourth part, the episodic buffer, which combines information into one scene.']],
      'Criticism': [
      ['critexec', 'The weakest part is the central executive, since nobody has clearly explained what it does.'],
      ['critkf', 'Case studies such as KF are hard to generalise, as brain injuries differ.']] } } },
  economics: { conflicts: ['ped'], notes: {
    A: { 'Elasticity': [
      ['def', 'Price elasticity of demand measures how much quantity demanded responds to a change in price.'],
      ['formula', 'It is the percentage change in quantity divided by the percentage change in price.'],
      ['elastic', 'Demand is elastic when the figure is greater than 1.'],
      ['ped', 'In the coffee example a 10% price rise cut sales by 20%.']],
      'What affects it': [
      ['subs', 'Goods with many substitutes have more elastic demand.'],
      ['need', 'Necessities such as insulin are inelastic.']] },
    B: { 'Price elasticity': [
      ['def', 'PED tells you how sensitive buyers are to price.'],
      ['inelastic', 'Demand is inelastic when the figure is below 1.'],
      ['ped', 'Coffee example: price went up 10% and sales fell 30%.'],
      ['subs', 'If people can easily switch to something else, demand reacts more to price.'],
      ['time', 'Demand becomes more elastic over time as people find alternatives.']],
      'Revenue': [['revel', 'Raising the price lowers total revenue when demand is elastic.']] },
    C: { 'PED': [
      ['formula', 'Work it out as % change in quantity demanded over % change in price.'],
      ['need', 'People keep buying essentials like medicine even when the price goes up.'],
      ['time', 'In the short run people are stuck with their habits, so demand responds less than in the long run.'],
      ['share', 'Cheap items that take up little of your income, like salt, have inelastic demand.']],
      'Firms': [
      ['revin', 'If demand is inelastic, a higher price brings in more total revenue.'],
      ['tax', 'Governments tax cigarettes partly because demand is inelastic, so the tax raises a lot of money.']] },
    D: { 'Using elasticity': [
      ['revel', 'With elastic demand, putting prices up means the firm earns less overall.'],
      ['revin', 'Total revenue rises with price when demand is inelastic.'],
      ['tax', 'Tobacco duty raises steady income because smokers do not cut back much.'],
      ['elastic', 'A value above 1 means demand is elastic.'],
      ['cross', 'Cross elasticity looks at how the price of one good affects demand for another.']] } } },
}

// Twice the size, two topics in one lecture: does it still keep them apart?
LECTURES.both = { conflicts: [...LECTURES.memory.conflicts, ...LECTURES.economics.conflicts], notes: Object.fromEntries(
  ['A', 'B', 'C', 'D'].map(k => [k, { ...LECTURES.memory.notes[k], ...LECTURES.economics.notes[k] }])) }

const pairs = (gs: string[][]) => { const o = new Set<string>(); for (const g of gs) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) o.add([g[i], g[j]].sort().join('|')); return o }

// By address, not `import`: the site is built without the backend folder.
const shared = import(pathToFileURL('../backend/supabase/functions/_shared/openai.ts').href)

async function group(effort: string, input: string): Promise<{ g: Grouping | null; tokens: string; ms: number }> {
  const t = Date.now()
  const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', signal: AbortSignal.timeout(80_000),
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(await shared).chatModel({ temperature: 0, effort }), messages: [{ role: 'system', content: GROUPING_SYSTEM }, { role: 'user', content: input }], response_format: { type: 'json_schema', json_schema: GROUPING_SCHEMA } }) })
  if (!r.ok) throw new Error(`${effort} ${r.status} ${(await r.text()).slice(0, 200)}`)
  const j = await r.json()
  return { g: JSON.parse(j.choices[0].message.content), tokens: `${j.usage.prompt_tokens}+${j.usage.completion_tokens}`, ms: Date.now() - t }
}

async function run(name: string, model: string, show: boolean) {
  const { notes, conflicts } = LECTURES[name]
  const label = new Map<string, string>()
  const contributions: Contribution[] = Object.entries(notes).map(([id, secs]) => ({ id, sections: Object.entries(secs).map(([heading, ps]) => ({ heading, points: ps.map(([f, t]) => { label.set(t, f); return t }) })) }))
  const points = numberPoints(contributions)
  const { g, tokens, ms } = await group(model, groupingInput(points))
  const sheet = buildSheet(points, g)
  const seen = new Set<number>(), got: string[][] = []
  for (const s of g!.sections) for (const x of s.groups) { const c = x.filter(n => n >= 1 && n <= points.length && !seen.has(n)); c.forEach(n => seen.add(n)); got.push(c.map(String)) }
  const byFact = new Map<string, string[]>(); for (const p of points) { const f = label.get(p.text)!; byFact.set(f, [...(byFact.get(f) ?? []), String(p.n)]) }
  const want = pairs([...byFact.values()]), have = pairs(got)
  const hit = [...have].filter(p => want.has(p)).length
  const text = (n: string) => points[Number(n) - 1].text
  const wrong = [...have].filter(p => !want.has(p)).map(p => p.split('|').map(text).join('  <>  '))
  const missed = [...want].filter(p => !have.has(p)).map(p => p.split('|').map(text).join('  <>  '))
  const flat = sheet.flatMap(s => s.points)
  const flagged = new Set(flat.filter(p => p.conflict.length).map(p => label.get(p.text)!))
  const shown = flat.flatMap(p => [p.text, ...p.also, ...p.conflict])
  const best = Math.max(...contributions.map(c => new Set(c.sections.flatMap(s => s.points.map(t => label.get(t)))).size))
  console.log(`${name} ${model}: joined ${hit}/${want.size}, wrong joins ${wrong.length}, flagged ${conflicts.filter(c => flagged.has(c)).length}/${conflicts.length} (+${[...flagged].filter(f => !conflicts.includes(f)).length} false), facts ${new Set(shown.map(t => label.get(t))).size}/${byFact.size} (best student ${best}), invented ${shown.filter(t => !label.has(t)).length}, model dropped ${points.length - seen.size}, ${tokens} tokens, ${ms} ms`)
  if (show) {
    wrong.forEach(w => console.log('   WRONG ', w)); missed.forEach(w => console.log('   missed', w))
    for (const s of sheet) { console.log(`   ## ${s.heading}`); for (const p of s.points) console.log(`    - (${p.by.length}) ${p.text}${p.conflict.length ? `  CHECK: ${p.conflict.join(' / ')}` : ''}`) }
  }
}

const edge = readFileSync('../backend/supabase/functions/class-sheet/index.ts', 'utf8')
if (!edge.includes(GROUPING_SYSTEM)) { console.log('FAILED the edge function has different instructions from lib/classSheet.ts'); process.exitCode = 1 }

const models = process.argv.slice(2).length ? process.argv.slice(2) : ['medium']
const jobs = models.flatMap(m => Object.keys(LECTURES).flatMap(l => [0, 1, 2].map(i => run(l, m, i === 0).catch(e => console.log('FAILED', String(e))))))
void Promise.all(jobs)
