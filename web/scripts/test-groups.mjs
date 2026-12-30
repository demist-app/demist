// End-to-end check of study groups (migration 048) through the real server
// route and the live database, with throwaway internal accounts deleted
// afterwards. Needs the site running:
//   npx next dev   then   node scripts/test-groups.mjs [http://localhost:3000] [--sheet]
// --sheet also runs the real combining (costs about 1 cent).
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const BASE = process.argv.find(a => a.startsWith('http')) ?? 'http://localhost:3000'
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
let failures = 0
const check = (ok, msg, extra) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 300)}`}`); if (!ok) failures++ }
const made = []

async function person(tag, internal = true) {
  const email = `group-test-${tag}-${randomUUID().slice(0, 8)}@demist.app`, password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  made.push(data.user.id)
  { const { error: e } = await admin.from('profiles').update({ date_of_birth: '2004-05-06', ...(internal ? { is_internal: true } : {}) }).eq('id', data.user.id); if (e) throw e }
  const jar = new Map()
  const client = createServerClient(URL_, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: cs => cs.forEach(c => jar.set(c.name, c.value)) } })
  const { error: e2 } = await client.auth.signInWithPassword({ email, password })
  if (e2) throw e2
  const token = (await client.auth.getSession()).data.session.access_token
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  const read = async r => ({ ...(await r.json().catch(() => ({}))), status: r.status })
  return { id: data.user.id, client,
    get: q => fetch(`${BASE}/api/groups?${q}`, { headers: { cookie } }).then(read),
    // As the iPhone app signs in: its own token, no cookies.
    phone: (q, action, body = {}) => fetch(`${BASE}/api/groups${q ? `?${q}` : ''}`, { method: action ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(action ? { body: JSON.stringify({ action, ...body }) } : {}) }).then(read),
    post: (action, body = {}) => fetch(`${BASE}/api/groups`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) }).then(read) }
}
const T1 = 'Baddeley and Hitch proposed the working memory model in 1974. The phonological loop holds sounds and spoken words. The central executive directs attention between the parts. The essay is due on Friday at noon.'
const T2 = 'So the working memory model came out in 1947 from Baddeley and Hitch. Speech based information, spoken words, is kept in the phonological loop. The visuospatial sketchpad stores images and where things are. The essay is due on Friday at noon.'
const T3 = 'Photosynthesis happens in the chloroplast. Light reactions split water and release oxygen. The Calvin cycle fixes carbon dioxide into sugar using energy from the light reactions.'
const notes = (heading, points) => JSON.stringify({ v: 1, by: 'server', sections: [{ heading, points }] })
async function lecture(p, name, transcript, points, started, terms = []) {
  const { data, error } = await admin.from('sessions').insert({ user_id: p.id, name, subject: name, transcript, summary: notes(name, points), started_at: started, source: 'live' }).select('id').single()
  if (error) throw error
  if (terms.length) { const { error: e } = await admin.from('terms').insert(terms.map(([term, definition]) => ({ user_id: p.id, session_id: data.id, term, definition }))); if (e) throw e }
  return data.id
}

try {
  const [a, b, c, out, normal] = await Promise.all([person('a'), person('b'), person('c'), person('outsider'), person('normal', false)])
  const now = Date.now(), at = m => new Date(now - m * 60_000).toISOString()
  const [sa, sb, sbio, sold] = await Promise.all([
    lecture(a, 'Cognitive Psychology', T1, ['Baddeley and Hitch proposed the working memory model in 1974.', 'The phonological loop holds sounds and spoken words.', 'The central executive directs attention between the parts.'], at(120), [['Phonological loop', 'The part of memory that holds sounds.']]),
    lecture(b, 'Cog psych', T2, ['The working memory model came out in 1947, by Baddeley and Hitch.', 'Speech based information is kept in the phonological loop.', 'The visuospatial sketchpad stores images and where things are.'], at(117), [['phonological loops', 'Holds speech for a short time.'], ['Visuospatial sketchpad', 'Holds images.']]),
    lecture(b, 'Biology', T3, ['Light reactions split water and release oxygen.', 'The Calvin cycle fixes carbon dioxide into sugar.'], at(118)),
    lecture(a, 'Empty', 'Nothing here.', [], at(60)),
  ])

  // The switch and the door.
  check((await fetch(`${BASE}/api/groups`)).status === 401, 'signed out is refused')
  const open = /groups: 'on'/.test(readFileSync('lib/features.ts', 'utf8'))
  check((await normal.get('')).status === (open ? 200 : 403), `an ordinary account is ${open ? 'let in' : 'refused'}`)
  for (const t of ['study_groups', 'study_group_members', 'group_lectures', 'group_contributions', 'content_reports', 'report_decisions', 'sharing_blocks'])
    check(!!(await a.client.from(t).select('*').limit(1)).error, `a browser cannot read ${t}`)
  check(!!(await a.client.rpc('group_join', { p_user: a.id, p_code: 'x'.repeat(24), p_shown: null })).error, 'a browser cannot call group_join directly')

  // Create and join.
  const g = await a.post('create', { name: '  Cognitive   Psychology ', shownName: 'Sam' })
  check(g.status === 200 && !!g.id, 'create a group', g)
  check((await a.post('create', { name: '   ' })).status === 400, 'a blank name is refused')
  const v = await a.get(`group=${g.id}`)
  check(v.name === 'Cognitive Psychology' && v.owner && v.members?.length === 1 && v.inviteCode?.length >= 16, 'the owner sees the group', v)
  check(!JSON.stringify(v).includes(a.id), 'account ids are never sent')
  check((await b.post('join', { code: 'nope' })).error === 'unknown', 'a bad link is refused')
  check((await b.post('join', { code: v.inviteCode, shownName: 'Priya' })).status === 200, 'B joins')
  check((await b.post('join', { code: v.inviteCode })).status === 200 && (await a.get(`group=${g.id}`)).members.length === 2, 'joining twice adds nobody')
  await c.post('join', { code: v.inviteCode })
  check((await out.get(`group=${g.id}`)).status === 404, 'an outsider cannot read the group')

  // Adding notes.
  check((await a.post('contribute', { groupId: g.id, sessionId: sa })).error === 'agree_first', 'asked to agree before the first notes')
  check((await b.post('preview', { groupId: g.id, sessionId: sa })).status === 404, "B cannot add A's lecture")
  check((await a.post('preview', { groupId: g.id, sessionId: sold })).error === 'no_notes', 'a lecture without notes is refused')
  check((await out.post('contribute', { groupId: g.id, sessionId: sa, agree: true })).status === 404, 'an outsider cannot add notes')
  const seen = (await a.post('preview', { groupId: g.id, sessionId: sa })).version
  check((await a.post('contribute', { groupId: g.id, sessionId: sa, agree: true, hide: ['0.2'], version: 'old' })).error === 'notes_changed', 'notes that changed after the preview are not shared')
  const l1 = await a.post('contribute', { groupId: g.id, sessionId: sa, agree: true, hide: ['0.2'], version: seen })
  check(l1.status === 200, 'A adds notes', l1)
  const s1 = await c.get(`lecture=${l1.id}`)
  check(s1.people === 1 && !s1.stale && s1.sections?.flatMap(s => s.points).length === 2, 'one person\'s sheet works alone, hidden point left out', s1)
  check(s1.reminders?.some(r => /due on Friday/.test(r)), 'the deadline is shown')
  check(!JSON.stringify(s1).includes('central executive'), 'the hidden point is nowhere in what is sent')
  const p = await b.post('preview', { groupId: g.id, sessionId: sb })
  check(p.suggested === l1.id, "B's notes are matched to the same lecture", p)
  check((await b.post('preview', { groupId: g.id, sessionId: sbio })).suggested === null, 'a different lecture at the same time is not matched')
  const l2 = await b.post('contribute', { groupId: g.id, sessionId: sb, lectureId: p.suggested, agree: true })
  check(l2.id === l1.id, 'B joins the same sheet')
  check((await c.get(`group=${g.id}`)).lectures[0].fresh === true, 'new to C')
  const s2 = await c.get(`lecture=${l1.id}`)
  check(s2.people === 2 && s2.stale === true && s2.sections.flatMap(s => s.points).length === 5, 'before combining, every point is already readable', s2)
  check(s2.words.length === 2, 'the same word from two people is shown once', s2.words)
  check(s2.reminders.length === 1, 'the same reminder is shown once', s2.reminders)
  const bio = await b.post('contribute', { groupId: g.id, sessionId: sbio })
  check(bio.id !== l1.id, 'a new lecture starts its own sheet')
  const typed = await c.post('type', { groupId: g.id, lectureId: l1.id, agree: true, text: 'Sketchpad\n- stores pictures\nHello <script>alert(1)</script> there.' })
  check(typed.id === l1.id && (await c.get(`lecture=${l1.id}`)).mine === 'typed', 'C adds typed notes', typed)
  check((await out.get(`lecture=${l1.id}`)).status === 404, 'an outsider cannot read a sheet')

  if (process.argv.includes('--sheet')) {
    const denied = await out.client.functions.invoke('class-sheet', { body: { lecture_id: l1.id } })
    check(!!denied.error, 'an outsider cannot start combining')
    const [r1, r2] = await Promise.all([a.client.functions.invoke('class-sheet', { body: { lecture_id: l1.id } }), b.client.functions.invoke('class-sheet', { body: { lecture_id: l1.id } })])
    const ok = [r1, r2].filter(r => r.data?.ok).length
    check(ok >= 1, 'combining works', [r1.data, r1.error?.message, r2.data])
    check([r1, r2].filter(r => r.data?.ok && !r.data.already).length === 1, 'two at once only pay once', [r1.data, r2.data])
    const s3 = await c.get(`lecture=${l1.id}`)
    const pts = s3.sections.flatMap(s => s.points)
    check(!s3.stale, 'the sheet is up to date')
    check(pts.some(x => x.by.length >= 2 && /loop/i.test(x.text)), 'the loop is one point from two people', pts)
    check(pts.some(x => x.conflict.length && /19[47]/.test(x.text)), '1974 and 1947 are flagged', pts)
    await b.post('withdraw', { lectureId: l1.id })
    const s4 = await c.get(`lecture=${l1.id}`)
    check(s4.people === 2 && !JSON.stringify(s4).includes('1947'), "B's words leave the sheet at once", s4)
    await b.post('contribute', { groupId: g.id, sessionId: sb, lectureId: l1.id })
  }

  // Asking the group (migration 051).
  if ((await a.get(`group=${g.id}`)).asks === null) console.log('SKIP asking the group: migration 051 is not applied')
  else {
    for (const t of ['group_requests', 'group_request_points']) check(!!(await a.client.from(t).select('*').limit(1)).error, `a browser cannot read ${t}`)
    check(!!(await a.client.rpc('group_ask', { p_user: a.id, p_group: g.id, p_title: 'x', p_held: '2026-12-01', p_lecture: null, p_refs: [] })).error, 'a browser cannot call group_ask directly')
    const dayAgo = n => new Date(now - n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
    check((await out.post('ask_lecture', { groupId: g.id, title: 'Memory', date: dayAgo(1) })).status === 404, 'an outsider cannot ask')
    check((await c.post('ask_lecture', { groupId: g.id, title: '  ', date: dayAgo(1) })).status === 400 && (await c.post('ask_lecture', { groupId: g.id, title: 'x', date: 'Tuesday' })).status === 400, 'a request needs a name and a date')
    const q1 = await c.post('ask_lecture', { groupId: g.id, title: 'Attention', date: dayAgo(1) })
    const q2 = await c.post('ask_lecture', { groupId: g.id, title: 'Statistics', date: dayAgo(2) })
    const seen = (await b.get(`group=${g.id}`)).asks
    check(seen.length === 2 && seen.every(x => !x.mine && !x.answer) && !JSON.stringify(seen).includes(c.id), 'the group sees it, without account ids', seen)
    check((await b.post('remove_ask', { requestId: q1.id })).error === 'not_owner', "a member cannot take off someone else's request")
    const sAtt = await lecture(b, 'Attention', 'Attention is limited, so we choose what to look at.', ['Attention is limited, so we choose what to look at.'], new Date(now - 86_400_000).toISOString())
    const att = await b.post('contribute', { groupId: g.id, sessionId: sAtt })
    const got = (await c.get(`group=${g.id}`)).asks.find(x => x.id === q1.id)
    check(got?.answer?.id === att.id, 'adding the lecture answers it', got)
    check(!(await b.get(`group=${g.id}`)).asks.some(x => x.id === q1.id), 'and it leaves the list for everyone else')
    check((await b.post('not_this', { requestId: q1.id })).error === 'not_owner', 'only the asker can say it was the wrong one')
    await c.post('not_this', { requestId: q1.id })
    check((await c.get(`group=${g.id}`)).asks.find(x => x.id === q1.id)?.answer === null, 'the asker opens it again')
    await b.post('contribute', { groupId: g.id, sessionId: sAtt, lectureId: att.id })
    check((await c.get(`group=${g.id}`)).asks.find(x => x.id === q1.id)?.answer === null, 'the same lecture does not answer it twice')
    const stats = await b.post('type', { groupId: g.id, title: 'Statistics', date: dayAgo(5), text: '- A t-test compares two means.', requestId: q2.id })
    check((await c.get(`group=${g.id}`)).asks.find(x => x.id === q2.id)?.answer?.id === stats.id, 'answered on purpose, whatever the date')
    await b.post('withdraw', { lectureId: stats.id })
    check((await b.get(`group=${g.id}`)).asks.some(x => x.id === q2.id), 'notes taken back: it is open again')

    const v1 = await c.get(`lecture=${l1.id}`)
    check(v1.keys?.length === v1.sections.length && v1.keys.every(Boolean) && v1.asks?.length === 0, 'every part can be asked about', v1.keys)
    const m1 = await c.post('ask_more', { lectureId: l1.id, key: v1.keys[0] })
    check(!!m1.id && (await a.post('ask_more', { lectureId: l1.id, key: v1.keys[0] })).id === m1.id, 'asked twice is one question', m1)
    check((await c.post('ask_more', { lectureId: l1.id, key: 'nonsense' })).status === 404, 'a part that is not there is refused')
    check((await out.post('add_point', { requestId: m1.id, text: 'Let me in', agree: true })).status === 404, 'an outsider cannot answer')
    const pt = await b.post('add_point', { requestId: m1.id, text: `The loop refreshes by repeating. ${'x'.repeat(2000)}` })
    const v2 = await c.get(`lecture=${l1.id}`)
    const shownPt = v2.asks.find(x => x.id === m1.id)
    check(shownPt?.section === 0 && shownPt.points.length === 1 && shownPt.points[0].by === 'Priya' && !shownPt.points[0].mine && shownPt.points[0].text.length === 600, 'the point shows under its part, cut to length', shownPt)
    check(!JSON.stringify(v2).includes(b.id), 'still no account ids')
    check((await c.post('remove_ask', { requestId: m1.id })).error === 'has_answers', "the asker cannot remove other people's answers")
    check((await c.post('remove_point', { pointId: pt.id })).error === 'not_owner', "a member cannot remove someone else's point")
    check((await a.post('remove_point', { pointId: pt.id })).status === 200, 'whoever runs the group can')
    await c.post('add_point', { requestId: m1.id, text: 'A point from C.' })
    await b.post('add_point', { requestId: m1.id, text: 'A point from B.' })

    // The iPhone app: signed in with a token, and blocking a classmate.
    check((await out.phone(`group=${g.id}`)).status === 404 && (await fetch(`${BASE}/api/groups`, { headers: { Authorization: 'Bearer a.b.c' } })).status === 401, 'the phone gets no further than its account, and a made-up token nowhere')
    const pg = await c.phone(`group=${g.id}`)
    check(pg.lectures?.length > 0 && (await c.phone('')).groups?.length === 1 && (await c.phone('', 'set_name', { groupId: g.id, shownName: 'Cam' })).status === 200, 'the phone reads and changes', pg)
    const bId = pg.members.find(m => m.name === 'Priya').id, cId = pg.members.find(m => m.me).id
    const all = await c.phone(`lecture=${l1.id}`), less = await c.phone(`lecture=${l1.id}&without=${bId},${cId},junk`)
    check(all.blocked === 0 && less.blocked === 1 && less.people === all.people - 1 && less.mine === 'typed', "only the blocked person's notes go, never your own", less)
    check(/sketchpad stores images/.test(JSON.stringify(all)) && !/sketchpad stores images|A point from B|Priya/.test(JSON.stringify(less)) && /A point from C/.test(JSON.stringify(less)), 'nothing they wrote is sent', less)
    check(less.stale === all.stale && less.keys.length === less.sections.length, 'blocking does not ask for the notes to be combined again')
    await b.post('ask_lecture', { groupId: g.id, title: 'From B', date: dayAgo(3) })
    check((await c.phone(`group=${g.id}`)).asks.some(x => x.title === 'From B') && !(await c.phone(`group=${g.id}&without=${bId}`)).asks.some(x => x.title === 'From B'), 'nor what they ask for')
    { const x = (await b.get(`group=${g.id}`)).asks.find(y => y.title === 'From B'); await b.post('remove_ask', { requestId: x.id }) }

    await c.post('leave', { groupId: g.id, keepNotes: false })
    const v3 = await a.get(`lecture=${l1.id}`)
    check(v3.asks.find(x => x.id === m1.id)?.points.map(x => x.text).join() === 'A point from B.', "someone who leaves takes their points, not other people's", v3.asks)
    check((await a.get(`group=${g.id}`)).asks.length === 0, 'and is no longer asking for lectures')
    await a.post('remove_ask', { requestId: m1.id })
    await b.post('withdraw', { lectureId: att.id })
    // Back as they were, for the checks below.
    await c.post('join', { code: v.inviteCode })
    await c.post('type', { groupId: g.id, lectureId: l1.id, agree: true, text: 'Sketchpad\n- stores pictures' })
  }

  // Owner powers, leaving, deletion.
  check((await b.post('reset_link', { groupId: g.id })).error === 'not_owner', 'a member cannot reset the link')
  check((await b.post('remove', { groupId: g.id, memberId: v.members[0].id })).error === 'not_owner', 'a member cannot remove people')
  const cId = (await c.get(`group=${g.id}`)).members.find(m => m.me).id
  await a.post('remove', { groupId: g.id, memberId: cId })
  check((await c.get(`lecture=${l1.id}`)).status === 404, 'a removed member cannot read')
  check((await c.post('join', { code: v.inviteCode })).error === 'unknown', 'and the old link no longer works')
  check((await a.get(`lecture=${l1.id}`)).people === 2, "a removed member's notes go")
  const del = await a.client.rpc('delete_user_data')
  check(!del.error, 'the owner deletes their account', del.error)
  const after = await b.get(`group=${g.id}`)
  check(after.owner === true && after.members.length === 1, 'the group survives with a new owner', after)
  const left = await b.get(`lecture=${l1.id}`)
  check(left.people === 1 && !JSON.stringify(left).includes('1974'), "the deleted account's notes are gone", left)
  await b.client.from('sessions').delete().eq('id', sbio)
  check((await b.get(`lecture=${bio.id}`)).status === 404, 'deleting a lecture removes its notes from the group')
  await b.post('leave', { groupId: g.id })
  check(!(await admin.from('study_groups').select('id').eq('id', g.id).maybeSingle()).data, 'the last person leaving removes the group')
} catch (e) { console.log('FAIL crashed:', e); failures++ } finally {
  for (const id of made) await admin.auth.admin.deleteUser(id).catch(() => {})
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED')
  process.exitCode = failures ? 1 : 0
}
