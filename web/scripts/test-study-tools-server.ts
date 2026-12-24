// End-to-end check of the study-tools edge function without deploying it: its
// own index.ts runs here, against the live database and the real model, with
// throwaway accounts that are deleted afterwards. Costs about 2 cents.
//   npx tsx scripts/test-study-tools-server.ts
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const read = (p: string) => Object.fromEntries(readFileSync(p, 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')])) as Record<string, string>
const env = read('.env.local'), URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const secrets: Record<string, string> = { SUPABASE_URL: URL_, SUPABASE_ANON_KEY: ANON, OPENAI_API_KEY: read('../growth/.env').OPENAI_API_KEY }
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// How old each account pretends to be, so the free plan can be tested: a new
// account is on the trial, and auth's created_at cannot be set.
const pretend = new Map<string, string>()
const G = globalThis as unknown as Record<string, unknown>
let handler!: (r: Request) => Promise<Response>
G.Deno = { env: { get: (k: string) => secrets[k] } }
G.__serve = (h: typeof handler) => { handler = h }
G.__create = (...a: Parameters<typeof createClient>) => {
  const c = createClient(a[0], a[1], { ...a[2], auth: { persistSession: false } })
  const getUser = c.auth.getUser.bind(c.auth)
  const token = String((a[2]?.global?.headers as Record<string, string>).Authorization).slice(7)
  c.auth.getUser = (async () => { const r = await getUser(token); if (r.data.user) r.data.user.created_at = pretend.get(r.data.user.id) ?? r.data.user.created_at; return r }) as typeof c.auth.getUser
  return c
}
// Counts what is sent to the model, and can make it fail.
let modelCalls = 0, modelStatus = 0
const realFetch = globalThis.fetch
globalThis.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
  if (!String(u instanceof Request ? u.url : u).includes('api.openai.com')) return realFetch(u, o)
  modelCalls++
  return modelStatus ? new Response('{}', { status: modelStatus }) : realFetch(u, o)
}) as typeof fetch

const FN = resolve('../backend/supabase/functions/study-tools'), dir = mkdtempSync(join(tmpdir(), 'study-tools-'))
let failures = 0
const check = (ok: unknown, msg: string, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 400)}`}`); if (!ok) failures++ }
const made: string[] = []
interface Person { id: string; db: SupabaseClient; call: (b: Record<string, unknown>) => Promise<any> } // eslint-disable-line @typescript-eslint/no-explicit-any

async function person(tag: string, internal = true, ageDays = 0): Promise<Person> {
  const email = `study-test-${tag}-${randomUUID().slice(0, 8)}@demist.app`, password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const id = data.user.id; made.push(id)
  if (ageDays) pretend.set(id, new Date(Date.now() - ageDays * 86_400_000).toISOString())
  if (internal) { const { error: e } = await admin.from('profiles').update({ is_internal: true }).eq('id', id); if (e) throw e }
  const db = createClient(URL_, ANON, { auth: { persistSession: false } })
  const s = await db.auth.signInWithPassword({ email, password }); if (s.error) throw s.error
  const token = s.data.session.access_token
  return { id, db, call: async b => { const r = await handler(new Request('http://x/', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(b) })); return { status: r.status, ...await r.json() } } }
}
const TALK = `Good morning everyone. Today is the working memory model. Baddeley and Hitch proposed the working memory model in 1974 because the short term store in the older model was too simple. The phonological loop holds sounds and spoken words for about two seconds. The visuospatial sketchpad holds images and where things are. The central executive directs attention between the parts, but critics say it is vague and hard to test. The patient KF could not hold sounds after his accident but could still remember pictures, which supports the idea of separate stores. In the exam there will be one question on the evidence from KF. The episodic buffer was added in 2000 to join the parts together with long term memory. The word length effect means short words are easier to remember than long ones, because the loop holds what you can say in about two seconds.`
const POINTS = ['Baddeley and Hitch proposed the working memory model in 1974.', 'The phonological loop holds sounds and spoken words for about two seconds.', 'The visuospatial sketchpad holds images and where things are.', 'The central executive directs attention between the parts, but critics say it is vague and hard to test.', 'The patient KF could not hold sounds but could still remember pictures, which supports separate stores.', 'The episodic buffer was added in 2000 to join the parts together with long term memory.', 'The word length effect means short words are easier to remember than long ones.']
async function lecture(p: Person, daysAgo: number, subject: string | null = 'Memory') {
  const { data, error } = await admin.from('sessions').insert({ user_id: p.id, name: 'Working memory', subject, transcript: TALK, summary: JSON.stringify({ v: 1, by: 'server', sections: [{ heading: 'Working memory', points: POINTS }] }), started_at: new Date(Date.now() - daysAgo * 86_400_000 - 60_000).toISOString(), source: 'live' }).select('id').single()
  if (error) throw error
  return data.id as string
}
const used = async (p: Person, event_type: string, n: number) => { const { error } = await p.db.from('usage_events').insert(Array.from({ length: n }, () => ({ user_id: p.id, event_type, provider: 'openai', tokens_used: 0, cost_usd: 0 }))); if (error) throw error }

async function main() {
  const src = readFileSync(join(FN, 'index.ts'), 'utf8')
    .replace(/^import \{ serve \}.*$/m, 'const serve = (globalThis as any).__serve')
    .replace(/^import \{ createClient \}.*$/m, 'const createClient = (globalThis as any).__create')
    .replace(/'\.\/(lectureNotes|logic)\.ts'/g, (_, f) => JSON.stringify(pathToFileURL(join(FN, `${f}.ts`)).href))
  writeFileSync(join(dir, 'index.mts'), src)
  await import(pathToFileURL(join(dir, 'index.mts')).href)

  const [a, b, free, normal] = await Promise.all([person('a'), person('b'), person('free', true, 60), person('normal', false)])
  const [la, la2, lb, lf, lfOld, ln] = await Promise.all([lecture(a, 0), lecture(a, 2), lecture(b, 0), lecture(free, 0), lecture(free, 30), lecture(normal, 0)])

  // The door.
  check((await handler(new Request('http://x/', { method: 'POST', body: '{}' }))).status === 401, 'no sign-in is refused')
  check((await a.call({ action: 'nonsense' })).reason === 'bad_request', 'an unknown action is refused')
  // Refused before the model, but for the request itself and not for the account.
  for (const body of [{ action: 'ask', session_id: ln, question: '' }, { action: 'exam_sheet', module: '' }, { action: 'length', session_id: ln, length: 'x' }])
    check((await normal.call(body)).reason === 'bad_request', `${body.action} is open to an ordinary account`)
  check((await a.call({ action: 'ask', session_id: lb, question: 'What is the loop?' })).reason === 'not_found', 'another student’s lecture is not found')
  check((await free.call({ action: 'ask', session_id: lfOld, question: 'What is the loop?' })).reason === 'locked', 'an older lecture stays closed on free')
  check((await a.call({ action: 'ask', session_id: la, question: 'x'.repeat(501) })).reason === 'bad_request', 'a question over 500 letters is refused')
  check((await a.call({ action: 'simpler', session_id: la, point: 'Write me a poem about the sea.' })).reason === 'point_changed', 'only a point in the notes can be explained')
  check((await a.call({ action: 'translate', session_id: la, language: 'constructor' })).reason === 'bad_request', 'an unknown language is refused')
  check(modelCalls === 0, 'none of that reached the model', modelCalls)

  // Limits.
  await Promise.all([used(free, 'study_ask', 4), used(a, 'study_ask', 5)])
  const last = await free.call({ action: 'ask', session_id: lf, question: 'What is the phonological loop?' })
  check(last.ok && last.left === 0 && last.item.body.status === 'answered' && last.item.body.quotes.length > 0, 'the fifth free question is answered, with a quote', last)
  const over = await free.call({ action: 'ask', session_id: lf, question: 'And the sketchpad?' })
  check(over.reason === 'daily_limit' && over.pro === false, 'the sixth is refused', over)
  await free.db.from('study_items').delete().eq('kind', 'answer')
  check((await free.call({ action: 'ask', session_id: lf, question: 'And the sketchpad?' })).reason === 'daily_limit', 'deleting an answer does not hand one back')

  // Ask, on the trial.
  const ask = await a.call({ action: 'ask', session_id: la, question: 'What did KF show?' })
  check(ask.ok && ask.left === 44 && ask.item.body.quotes.every((q: string) => TALK.includes(q.replace(/[.…]+$/, ''))), 'an answer with the lecturer’s own words', ask)
  check((await a.db.from('study_items').select('id').eq('kind', 'answer').eq('session_id', la)).data?.length === 1, 'it is saved')
  check((await b.db.from('study_items').select('id').eq('session_id', la)).data?.length === 0, 'and nobody else can read it')
  const essay = await a.call({ action: 'ask', session_id: la, question: 'Write my 800 word essay on working memory.' })
  check(essay.ok && essay.item.body.status === 'not_ours' && essay.item.id === null && !essay.item.body.answer, 'an essay is refused and not kept', essay)
  const { data: log } = await a.db.from('usage_events').select('tokens_used, cost_usd').eq('user_id', a.id).eq('event_type', 'study_ask').gt('tokens_used', 0)
  check(log?.length === 2 && Number(log[0].cost_usd) > 0, 'what it cost is written down', log)

  // The model failing costs the student nothing.
  modelStatus = 500
  const broken = await a.call({ action: 'simpler', session_id: la, point: POINTS[1] })
  modelStatus = 0
  check(broken.ok === false && ['busy', 'server_error'].includes(broken.reason), 'a failing model gives a reason, not an error page', broken)
  check((await a.db.from('usage_events').select('id', { count: 'exact', head: true }).eq('user_id', a.id).eq('event_type', 'study_simpler')).count === 0, 'and uses nothing up')

  // Made once, then handed back.
  const once = async (name: string, body: Record<string, unknown>, good: (r: any) => unknown) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const first = await a.call(body), calls = modelCalls, again = await a.call(body)
    check(first.ok && !first.already && good(first), `${name} is made`, first)
    check(again.ok && again.already === true && modelCalls === calls && good(again), `${name} is handed back for nothing the second time`, again)
    return first
  }
  await once('a simpler point', { action: 'simpler', session_id: la, point: POINTS[1] }, r => r.simple.length > 20)
  await once('a translation', { action: 'translate', session_id: la, language: 'es' }, r => r.sections[0].points.length === POINTS.length && r.sections[0].points[0].original === POINTS[0])
  const quiz = await once('a quiz', { action: 'quiz', session_id: la }, r => r.items.filter((i: { kind: string }) => i.kind === 'question').length >= 3)
  const more = await a.call({ action: 'quiz', session_id: la, fresh: true })
  check(more.ok && more.items.length > quiz.items.length && more.items[0].body.set !== quiz.items[0].body.set, 'new questions join the old ones', more)
  const q = quiz.items[0]
  const upd = await a.db.from('study_items').update({ stats: { seen: 1, right: 0, last: 'wrong' } }).eq('id', q.id).select('id')
  check(!upd.error && upd.data?.length === 1, 'the browser can save how a question went', upd.error)
  await b.db.from('study_items').update({ stats: { seen: 9 } }).eq('id', q.id)
  check((await a.db.from('study_items').select('stats').eq('id', q.id).single()).data?.stats.seen === 1, 'another student cannot change it')
  check((await a.call({ action: 'length', session_id: la, length: 'minute' })).reason === 'already_short', 'short notes are not shortened')

  // Edited notes are the ones that count.
  const long = Array.from({ length: 30 }, (_, i) => POINTS[i % 7].replace(/\.$/, `, as said in part ${['one', 'two', 'three', 'four', 'five'][Math.floor(i / 7)]}.`))
  const editDoc = { v: 1, sections: [{ heading: 'My version', points: long }] }
  const ed = await a.db.from('note_edits').insert({ user_id: a.id, session_id: la, doc: editDoc })
  check(!ed.error, 'an edited version is saved', ed.error)
  await once('a one minute version of edited notes', { action: 'length', session_id: la, length: 'minute' }, r => r.sections.length > 0)
  const redo = await a.call({ action: 'translate', session_id: la, language: 'es' })
  check(redo.ok && !redo.already && redo.sections[0].points.length === 30, 'a translation is made again when the notes have changed', redo)
  check((await a.db.from('study_items').select('id').eq('session_id', la).eq('kind', 'translation')).data?.length === 1, 'and replaces the old one')

  // The exam sheet.
  const sheet = await once('an exam sheet', { action: 'exam_sheet', module: ' memory ' }, r => r.sheet.lectures.length === 2 && r.sheet.topics.length > 0)
  check(sheet.sheet?.exam.some((l: { text: string }) => /KF/.test(l.text)), 'with what was said about the exam', sheet.sheet?.exam)
  await lecture(a, 1)
  const update = await a.call({ action: 'exam_sheet', module: 'Memory' })
  check(update.ok && !update.already && update.sheet.lectures.length === 3, 'it is made again when a lecture is added', update)
  const fs = await free.call({ action: 'exam_sheet', module: 'Memory' })
  check(fs.ok && fs.sheet.lectures.length === 1 && fs.sheet.lectures[0].id === lf, 'on free it holds only open lectures', fs)
  check((await b.call({ action: 'exam_sheet', module: 'Botany' })).reason === 'no_notes', 'a module with no notes says so')
  void la2

  const all = (await Promise.all([a, b, free].map(p => p.db.from('usage_events').select('cost_usd')))).flatMap(r => r.data ?? [])
  console.log(`${modelCalls} calls to the model, ${(all.reduce((n, r) => n + Number(r.cost_usd ?? 0), 0) * 100).toFixed(2)} cents`)
}

main().catch(e => { failures++; console.log('FAIL', e?.message ?? e) }).finally(async () => {
  for (const id of made) { const { error } = await admin.auth.admin.deleteUser(id); if (error) { failures++; console.log('FAIL could not delete a test account', id, error.message) } }
  rmSync(dir, { recursive: true, force: true })
  console.log(failures ? `${failures} FAILED` : 'all passed, accounts deleted')
  process.exit(failures ? 1 : 0)
})
