// Classes, deadlines and the named lecture against the live database, as two
// throwaway students deleted afterwards. No server needed:
//   node scripts/test-timetable-live.mjs   (from web/)
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
const open = key => createClient(env.NEXT_PUBLIC_SUPABASE_URL, key, { auth: { persistSession: false } })
const admin = open(env.SUPABASE_SERVICE_ROLE_KEY)
let failures = 0
const check = (ok, msg, extra) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 300)}`}`); if (!ok) failures++ }
const made = []
async function person() {
  const email = `timetable-test-${randomUUID().slice(0, 8)}@demist.app`, password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  made.push(data.user.id)
  await admin.from('profiles').update({ is_internal: true }).eq('id', data.user.id)
  const c = open(env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  const { error: e } = await c.auth.signInWithPassword({ email, password })
  if (e) throw e
  return { id: data.user.id, c }
}
const entry = (uid, days, title = 'Memory lecture') => ({ uid, title, module: 'Memory', location: 'Room 4', starts_at: new Date(Date.UTC(2027, 0, 18 + days, 10)).toISOString(), ends_at: new Date(Date.UTC(2027, 0, 18 + days, 11)).toISOString() })
const save = (p, rows) => p.c.from('timetable_entries').upsert(rows, { onConflict: 'user_id,uid,starts_at' })
const count = async p => (await p.c.from('timetable_entries').select('id', { count: 'exact', head: true })).count

try {
  const [a, b] = await Promise.all([person(), person()])

  const rows = Array.from({ length: 200 }, (_, i) => entry('w,1"(x)', i))
  let r = await save(a, rows); check(!r.error, 'a batch of 200 classes saves', r.error)
  r = await save(a, rows.map(x => ({ ...x, location: 'Room 9' }))); check(!r.error && await count(a) === 200, 'the same file twice changes and does not double', r.error ?? await count(a))
  check((await a.c.from('timetable_entries').select('location').limit(1).single()).data?.location === 'Room 9', 'the new room is kept')
  r = await save(b, rows.slice(0, 3)); check(!r.error && await count(b) === 3, 'another student can have the same class', r.error)
  check((await b.c.from('timetable_entries').select('user_id')).data?.every(x => x.user_id === b.id), 'and sees only their own')
  const { data: ids } = await a.c.from('timetable_entries').select('id').order('starts_at').limit(100)
  await b.c.from('timetable_entries').delete().in('id', ids.map(x => x.id)); check(await count(a) === 200, 'and cannot remove someone else’s')
  r = await a.c.from('timetable_entries').delete().in('id', ids.map(x => x.id)); check(!r.error && await count(a) === 100, '100 removed in one request', r.error)

  // The insert the recorder makes, with and without a name.
  const s1 = await a.c.from('sessions').insert({ user_id: a.id, subject: 'Memory', year_of_study: null, capture_mode: 'microphone', name: 'Memory lecture' }).select('id, name').single()
  check(s1.data?.name === 'Memory lecture', 'a recording starts with the class’s name', s1.error)
  const s2 = await a.c.from('sessions').insert({ user_id: a.id, subject: 'Memory', year_of_study: null, capture_mode: 'microphone' }).select('id, name').single()
  check(s2.data?.name === null, 'and without one, exactly as before', s2.error)

  const COLS = 'id, session_id, key, title, quote, module, due_on, status'
  const add = (p, row) => p.c.from('deadlines').insert(row).select(COLS).single()
  const d = await add(a, { key: 'said:1', session_id: s1.data.id, title: 'Essay, by 12:00', quote: 'The essay is due on Friday.', module: 'Memory', due_on: '2027-01-22' })
  check(d.data?.due_on === '2027-01-22' && d.data.status === 'open', 'a deadline from a lecture', d.error)
  check((await add(a, { key: 'said:1', session_id: s1.data.id, title: 'Not a deadline', status: 'hidden' })).error?.code === '23505', 'the same sentence cannot be answered twice')
  const no = await add(a, { key: 'said:2', session_id: s1.data.id, title: 'Not a deadline', status: 'hidden' }); check(no.data?.status === 'hidden' && no.data.quote === null, 'a refusal keeps none of the words', no.error)
  const hand = await add(a, { title: 'Portfolio', due_on: null }); check(!!hand.data?.key, 'one added by hand, with no date', hand.error)
  check(!(await a.c.from('deadlines').update({ status: 'done' }).eq('id', hand.data.id)).error, 'ticked off')
  await a.c.from('deadlines').delete().eq('id', d.data.id); const back = await add(a, d.data); check(back.data?.id === d.data.id, 'deleted and put back the same', back.error)
  check(!!(await add(b, { title: 'x', session_id: s1.data.id })).error, 'nobody can hang a deadline on someone else’s lecture')
  check((await b.c.from('deadlines').select('id')).data?.length === 0, 'or read one')
  await a.c.from('sessions').delete().eq('id', s1.data.id)
  check((await a.c.from('deadlines').select('session_id').eq('id', d.data.id).single()).data?.session_id === null, 'deleting the lecture keeps the deadline')
} catch (e) { failures++; console.error('STOPPED', e.message ?? e) } finally {
  for (const id of made) { const { error } = await admin.auth.admin.deleteUser(id); if (error) { failures++; console.error('could not delete the test account', id, error.message) } }
  console.log(`${made.length} test accounts deleted. ${failures ? `${failures} FAILED` : 'All passed'}`)
  process.exit(failures ? 1 : 0)
}
