// End-to-end check of reports, take-downs and the age rule (migration 053)
// through the real routes and the live database, with throwaway internal
// accounts and reports deleted afterwards. Start the site WITHOUT an email key,
// or every run emails hello@demist.app:
//   RESEND_API_KEY= npx next dev   then   node scripts/test-reports.mjs [http://localhost:3000]
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { readFileSync } from 'node:fs'
import { createHmac, randomUUID } from 'node:crypto'

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = env.SUPABASE_SERVICE_ROLE_KEY
const BASE = process.argv.find(a => a.startsWith('http')) ?? 'http://localhost:3000'
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const must = r => { if (r.error) throw new Error(r.error.message); return r.data }
let failures = 0
const check = (ok, msg, extra) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 300)}`}`); if (!ok) failures++ }
const made = [], TAG = `test-${randomUUID().slice(0, 8)}`
const read = async r => ({ ...(await r.json().catch(() => ({}))), status: r.status })

async function person(tag, dob) {
  const email = `report-${TAG}-${tag}@demist.app`, password = randomUUID()
  const { user } = must(await admin.auth.admin.createUser({ email, password, email_confirm: true }))
  made.push(user.id)
  must(await admin.from('profiles').update({ is_internal: true, date_of_birth: dob }).eq('id', user.id))
  const jar = new Map()
  const client = createServerClient(URL_, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: cs => cs.forEach(c => jar.set(c.name, c.value)) } })
  must(await client.auth.signInWithPassword({ email, password }))
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  const send = (path, method, body) => fetch(`${BASE}${path}`, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(read)
  return { id: user.id, client,
    get: q => fetch(`${BASE}/api/groups?${q}`, { headers: { cookie } }).then(read),
    post: (action, body = {}) => send('/api/groups', 'POST', { action, ...body }),
    share: sessionId => send('/api/notes/share', 'POST', { sessionId }), unshare: sessionId => send('/api/notes/share', 'DELETE', { sessionId }),
    copy: shareId => send('/api/notes/copy', 'POST', { shareId }) }
}
const lecture = async (p, name) => must(await admin.from('sessions').insert({
  user_id: p.id, name, subject: name, source: 'live', started_at: new Date(Date.now() - 3_600_000).toISOString(),
  transcript: 'The phonological loop holds sounds and spoken words. The central executive directs attention.',
  summary: JSON.stringify({ v: 1, by: 'server', sections: [{ heading: name, points: ['The phonological loop holds sounds and spoken words.', 'The central executive directs attention.'] }] }),
}).select('id').single()).id
const key = id => createHmac('sha256', SERVICE).update(`demist-report:${id}`).digest('base64url')
const desk = (id, body, k = key(id)) => fetch(`${BASE}/api/reports/${id}`, { method: body ? 'POST' : 'GET', headers: { 'x-report-key': k, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }).then(read)
// Its own made-up address, so runs do not use up each other's hourly limit.
const IP = `test-${randomUUID()}`
const report = body => fetch(`${BASE}/api/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': IP }, body: JSON.stringify(body) }).then(read)
const page = path => fetch(`${BASE}${path}`).then(r => r.text()).then(t => t.replaceAll('<!-- -->', ''))
const latest = async () => must(await admin.from('content_reports').select('*').like('reason', `${TAG}%`).order('created_at', { ascending: false }).limit(1))[0]
const by = 'Test person'

try {
  const young = `${new Date().getFullYear() - 14}-01-02`
  const [a, b, none, kid] = await Promise.all([person('a', '2004-05-06'), person('b', '2003-02-01'), person('none', null), person('kid', young)])
  const [sa, sb, sn, sk] = await Promise.all([lecture(a, 'Memory'), lecture(b, 'Memory'), lecture(none, 'Memory'), lecture(kid, 'Memory')])

  // The age rule, on the server.
  for (const [p, s, code] of [[none, sn, 'age_unknown'], [kid, sk, 'too_young']]) {
    check((await p.share(s)).error === code && (await p.get('')).error === code && (await p.post('create', { name: 'x' })).error === code && (await p.post('join', { code: 'x'.repeat(24) })).error === code, `${code}: cannot share, open groups, create or join`)
  }
  must(await none.client.from('profiles').update({ date_of_birth: '2002-02-02' }).eq('id', none.id))
  check((await none.get('')).status === 200, 'answering the question opens it at once')

  // Shared notes.
  const link = await a.share(sa)
  check(!!link.id && (await page(`/n/${link.id}`)).includes('Report these notes'), 'a shared page has a report button', link)
  check((await report({ shareId: link.id, reason: '  ' })).status === 400 && (await report({ shareId: 'x'.repeat(24), reason: 'x' })).status === 404, 'an empty report, or one about nothing, is refused')
  check((await report({ shareId: link.id, reason: `${TAG} this is my material <b>`, contact: 'lecturer@example.com' })).ok === true, 'someone without an account can report')
  const r1 = await latest()
  check(r1?.share_id === link.id && r1.contact === 'lecturer@example.com' && r1.about.includes('Memory'), 'the report is saved', r1)
  check((await desk(r1.id, null, 'wrong')).status === 404 && (await desk(r1.id, null, key(randomUUID()))).status === 404, 'the report cannot be opened without its key')
  const d1 = await desk(r1.id)
  check(d1.share?.sections?.length === 1 && !JSON.stringify(d1).includes(a.id), 'the link shows what was reported, without account ids', d1)
  if (process.env.CRON_SECRET) {
    const remind = h => fetch(`${BASE}/api/cron/open-reports?dry=1`, { headers: h }).then(read)
    check((await remind({})).error === 'unauthorized' && (await remind({ authorization: `Bearer ${process.env.CRON_SECRET}` })).open >= 1, 'an open report is in the daily reminder')
  }
  check((await desk(r1.id, { action: 'hide_share' })).error === 'name_needed', 'a decision needs a name')
  const t0 = Date.now()
  check((await desk(r1.id, { action: 'hide_share', by })).share.hidden === true, 'take it down')
  check(!(await page(`/n/${link.id}`)).includes('phonological'), `gone for everyone (${Date.now() - t0} ms after pressing)`)
  check((await b.copy(link.id)).status === 404, 'and cannot be copied')
  check((await a.share(sa)).error === 'removed', 'sharing again does not bring it back')
  await a.unshare(sa); await a.client.from('shared_notes').delete().eq('session_id', sa)
  check(!!must(await admin.from('shared_notes').select('id').eq('id', link.id).maybeSingle()) && (await a.share(sa)).error === 'removed', 'nor does deleting the link first')
  await desk(r1.id, { action: 'show_share', by, note: 'Appeal: it was their own work.' })
  check((await page(`/n/${link.id}`)).includes('phonological'), 'an appeal puts it back')
  await desk(r1.id, { action: 'block_sharer', by })
  check((await a.share(sa)).error === 'blocked' && (await a.get('')).error === 'blocked' && !(await page(`/n/${link.id}`)).includes('phonological'), 'a stopped person cannot share, use groups, or keep links up')
  await desk(r1.id, { action: 'unblock_sharer', by })
  check((await a.get('')).status === 200 && (await page(`/n/${link.id}`)).includes('phonological'), 'and can again afterwards')
  check((await desk(r1.id, { action: 'close', by })).error === 'note_needed', 'finishing needs a reason')
  const done = await desk(r1.id, { action: 'close', by, note: 'Checked.' })
  check(!!done.closedAt && done.decisions.length === 5 && done.decisions.every(x => x.decided_by === by), 'every decision is in the record', done.decisions)
  check(!!(await admin.from('report_decisions').update({ note: 'changed' }).eq('report_id', r1.id)).error, 'the record cannot be changed')

  // Groups.
  const g = (await a.post('create', { name: 'Psychology', shownName: 'Sam' })).id
  const code = (await a.get(`group=${g}`)).inviteCode
  await b.post('join', { code, shownName: 'Priya' })
  const l = (await a.post('contribute', { groupId: g, sessionId: sa, agree: true })).id
  await b.post('contribute', { groupId: g, sessionId: sb, lectureId: l, agree: true })
  const other = (await b.post('type', { groupId: g, title: 'Statistics', date: '2026-12-01', text: '- A t-test compares two means.' })).id
  const sheet = await a.get(`lecture=${l}`)
  const ask = await a.post('ask_more', { lectureId: l, key: sheet.keys[0] })
  await b.post('add_point', { requestId: ask.id, text: 'An unkind remark.' })
  check((await page(`/g/${code}`)).includes('Report this group') && (await report({ inviteCode: code, reason: `${TAG} the name is rude` })).ok, 'a group can be reported from its invite')
  const r2 = await latest()
  check((await desk(r2.id)).lectures.length === 2, 'a report about the group shows all its lectures')
  check((await b.post('report', { groupId: g, lectureId: l, reason: `${TAG} unkind` })).ok, 'a member can report a lecture')
  const r3 = await latest(), d3 = await desk(r3.id)
  check(d3.signedIn && !d3.contact && d3.lectures.length === 1 && d3.lectures[0].notes.length === 2 && d3.lectures[0].points.length === 1, 'it shows that lecture, who wrote what, and not who reported', d3)
  check((await desk(r3.id, { action: 'hide_lecture', target: other, by })).status === 404, 'a report only reaches what was reported')
  await desk(r3.id, { action: 'delete_point', target: d3.lectures[0].points[0].id, by })
  check(!JSON.stringify(await a.get(`lecture=${l}`)).includes('unkind'), 'one point can be deleted')
  await desk(r3.id, { action: 'hide_lecture', target: l, by })
  const list = await a.get(`group=${g}`)
  check((await a.get(`lecture=${l}`)).error === 'removed' && list.lectures.length === 1 && !(await page(`/g/${code}`)).includes('Memory'), 'a lecture taken down is gone from the page, the list and the invite', list)
  check((await a.post('contribute', { groupId: g, sessionId: sa })).error === 'removed' && (await a.post('type', { groupId: g, lectureId: l, text: '- more text here' })).error === 'removed' && (await b.post('add_point', { requestId: ask.id, text: 'again' })).error === 'removed', 'and cannot be added again or added to')
  check((await a.post('preview', { groupId: g, sessionId: sa })).lectures.length === 1, 'nor is it offered when adding notes')
  await desk(r3.id, { action: 'show_lecture', target: l, by })
  check((await a.get(`lecture=${l}`)).people === 2, 'it can be put back')
  const mine = (await desk(r3.id)).lectures[0].notes.find(n => n.name === 'Priya')
  await desk(r3.id, { action: 'delete_notes', target: mine.id, by })
  check((await a.get(`lecture=${l}`)).people === 1, "one person's notes can be deleted alone")
  await desk(r2.id, { action: 'hide_group', by })
  check((await a.get(`group=${g}`)).error === 'removed' && (await a.get(`lecture=${other}`)).error === 'removed' && (await a.get('')).groups.length === 0 && (await none.post('join', { code })).error === 'unknown' && !(await page(`/g/${code}`)).includes('Psychology'), 'a closed group is gone everywhere')
  check((await b.post('leave', { groupId: g, keepNotes: false })).ok, 'but can still be left')
  await desk(r2.id, { action: 'show_group', by })
  check((await a.get(`group=${g}`)).name === 'Psychology', 'and opened again')
  must(await a.client.rpc('delete_user_data'))
  const gone = await desk(r1.id)
  check(gone.status === 200 && gone.share === null && gone.decisions.length === 5, 'the record outlives a deleted account, the notes do not', gone)
  let last; for (let i = 0; i < 11; i++) last = await report({ shareId: 'y'.repeat(24), reason: 'x' })
  check(last.status === 429, 'a flood of reports is slowed', last)
} catch (e) { console.log('FAIL crashed:', e); failures++ } finally {
  must(await admin.from('content_reports').delete().like('reason', `${TAG}%`))
  for (const id of made) await admin.auth.admin.deleteUser(id).catch(() => {})
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED')
  process.exitCode = failures ? 1 : 0
}
