// cd web && node scripts/test-copy-notes.mjs
// "Save a copy" end to end against the live database with throwaway accounts,
// deleted at the end. Runs the real route without a server: only the cookie
// reading and the analytics call are stood in for.
import { createClient } from '@supabase/supabase-js'
import { createJiti } from 'jiti'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

for (const l of readFileSync('.env.local', 'utf8').split(/\r?\n/)) { const i = l.indexOf('='); if (i > 0 && !l.startsWith('#')) process.env[l.slice(0, i)] ??= l.slice(i + 1).replace(/^["']|["']$/g, '') }
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const off = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY, off)
const stubs = mkdtempSync(join(tmpdir(), 'demist-copy-'))
writeFileSync(join(stubs, 'server.mjs'), 'export const createClient = async () => globalThis.__as')
writeFileSync(join(stubs, 'capture.mjs'), 'export const captureServer = async () => {}')
const jiti = createJiti(import.meta.url, { alias: { '@/lib/supabase-server': join(stubs, 'server.mjs'), '@/lib/serverCapture': join(stubs, 'capture.mjs'), '@': process.cwd() } })
const { POST } = await jiti.import('../app/api/notes/copy/route.ts')
const { copyOf } = await jiti.import('../lib/sharedNotes.ts')
const { parseNotes, groundedNotes } = await jiti.import('../lib/lectureNotes.ts')

let failures = 0
const check = (ok, msg, extra) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 300)}`}`); if (!ok) failures++ }
const made = []
async function person(internal = true) {
  const email = `copy-test-${randomUUID().slice(0, 8)}@demist.app`, password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  made.push(data.user.id)
  if (internal) { const { error: e } = await admin.from('profiles').update({ is_internal: true }).eq('id', data.user.id); if (e) throw e }
  const client = createClient(URL_, ANON, off)
  const { error: e2 } = await client.auth.signInWithPassword({ email, password })
  if (e2) throw e2
  return { id: data.user.id, client }
}
const save = async (who, shareId) => { globalThis.__as = who?.client ?? createClient(URL_, ANON, off); const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ shareId }) })); return { status: r.status, ...(await r.json()) } }

try {
  const [owner, mate, normal] = [await person(), await person(), await person(false)]
  const share = async (sections, reminders) => {
    const { data: s, error } = await admin.from('sessions').insert({ user_id: owner.id, name: 'Private name', transcript: 'secret transcript', started_at: new Date().toISOString() }).select('id').single()
    if (error) throw error
    const id = randomBytes(18).toString('base64url')
    const { error: e } = await admin.from('shared_notes').insert({ id, user_id: owner.id, session_id: s.id, title: 'Cardiac cycle', sections, reminders })
    if (e) throw e
    return { id, session: s.id }
  }
  const sections = [{ heading: 'Valves', points: ['Valves open because of pressure differences.', 'Stroke volume is about 70 ml at rest.'] }]
  const plain = await share(sections, ['The essay is due on Friday at noon.'])
  const short = await share([{ heading: '', points: ['SV x HR', `${'A very long point written by hand. '.repeat(22)}`.trim()] }], [])

  check((await save(null, plain.id)).status === 401, 'signed out is refused')
  check((await save(normal, plain.id)).status === 403, 'an ordinary account is refused while the switch is internal')
  check((await save(mate, 'nope')).status === 404 && (await save(mate, 'x'.repeat(24))).status === 404, 'a made-up link is refused')

  const [a, b] = await Promise.all([save(mate, plain.id), save(mate, plain.id)])
  check(a.id && a.id === b.id && [a.saved, b.saved].filter(Boolean).length === 1, 'pressed twice at once: one copy', { a, b })
  const again = await save(mate, plain.id)
  check(again.id === a.id && again.saved === false, 'saving again opens the first copy', again)
  const { data: rows } = await mate.client.from('sessions').select('*')
  check(rows?.length === 1, 'exactly one lecture in their History', rows?.length)
  const row = rows[0]
  check(row.name === 'Cardiac cycle' && row.source === 'shared_copy' && row.transcript === null && row.subject === null, 'says what it is and claims no transcript', row)
  const shown = groundedNotes(parseNotes(row.summary), row.transcript)
  check(JSON.stringify(shown[0]) === JSON.stringify(sections[0]) && shown[1].points[0].includes('essay is due'), 'notes and dates show with no transcript', shown)
  check(!JSON.stringify(row).includes(owner.id) && !JSON.stringify(row).includes('Private name') && !JSON.stringify(row).includes('secret'), 'nothing else about the owner comes with it')
  check((await owner.client.from('sessions').select('id').eq('id', a.id)).data?.length === 0, 'the owner cannot see the copy')

  const own = await save(owner, plain.id)
  check(own.id === plain.session, 'their own link opens their own lecture', own)
  const c = await save(mate, short.id)
  const { data: edit } = await mate.client.from('note_edits').select('doc').eq('session_id', c.id).maybeSingle()
  check(edit?.doc?.sections?.[0]?.points?.length === 2, 'very short and very long points survive', edit)
  check(copyOf({ sections, reminders: [] }).edits === null, 'ordinary notes are not marked as changed')

  await admin.from('shared_notes').delete().eq('id', plain.id)
  check((await save(mate, plain.id)).status === 404, 'a link that stopped being shared cannot be saved')
  check((await mate.client.from('sessions').select('id').eq('id', a.id)).data?.length === 1, 'the copy already saved stays')
  let last; for (let i = 0; i < 32; i++) last = await save(mate, 'y'.repeat(24))
  check(last.status === 429, 'limited after 30 an hour', last)
} finally {
  for (const id of made) {
    await admin.from('sessions').delete().eq('user_id', id)
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) { console.error('COULD NOT DELETE', id, error.message); failures++ }
  }
  const { data: left } = await admin.from('profiles').select('id').in('id', made)
  console.log(`cleaned up ${made.length} accounts, ${left?.length ?? '?'} left`)
  rmSync(stubs, { recursive: true, force: true })
}
process.exit(failures ? 1 : 0)
