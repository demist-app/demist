// Changed notes against the real database, with throwaway accounts deleted
// afterwards. Given the address of a running site it also checks that sharing
// and study groups use the changed version.
//   npx tsx scripts/test-note-edits-live.ts [http://localhost:3000]
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { noteEditStore, readEdit, tidy } from '../lib/noteEdits'
import { noteEditBackend } from '../lib/noteEditsDb'
import { editedSections } from '../lib/noteEditsServer'
import type { NotesSection } from '../lib/lectureNotes'

const env = Object.fromEntries(readFileSync('.env.local', 'utf8').split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
const BASE = process.argv.find(a => a.startsWith('http'))
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const made: string[] = []
let failures = 0
const check = (ok: boolean, msg: string, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${ok || extra === undefined ? '' : ` -> ${JSON.stringify(extra).slice(0, 300)}`}`); if (!ok) failures++ }
// jsonb gives keys back in its own order.
const sorted = (_: string, v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v
const same = (a: unknown, b: unknown) => JSON.stringify(a, sorted) === JSON.stringify(b, sorted)

async function person(internal: boolean) {
  const email = `notes-test-${randomUUID().slice(0, 8)}@demist.app`, password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  made.push(data.user.id)
  if (internal) { const { error: e } = await admin.from('profiles').update({ is_internal: true }).eq('id', data.user.id); if (e) throw e }
  const jar = new Map<string, string>()
  const client = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: cs => cs.forEach(c => jar.set(c.name, c.value)) } })
  const { error: e2 } = await client.auth.signInWithPassword({ email, password })
  if (e2) throw e2
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  const post = async (path: string, body: unknown) => { const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json().catch(() => ({}))) } }
  return { id: data.user.id, client, post }
}
const T = 'Baddeley and Hitch proposed the working memory model in 1974. The phonological loop holds sounds and spoken words.'
const ORIGINAL: NotesSection[] = [{ heading: 'Memory', points: ['Baddeley and Hitch proposed the working memory model in 1974.', 'The phonological loop holds sounds and spoken words.'] }]
const MINE: NotesSection[] = [{ heading: 'Memory & <me>', points: ['ask Priya', 'Craik said 5-7 "items" in 1972 \\ café', 'الذاكرة 工作 🧠'] }]
async function lecture(id: string) {
  const { data, error } = await admin.from('sessions').insert({ user_id: id, name: 'Memory', transcript: T, summary: JSON.stringify({ v: 1, by: 'server', sections: ORIGINAL }), started_at: new Date().toISOString(), source: 'live' }).select('id').single()
  if (error) throw error
  return data.id as string
}

async function main() {
  try {
    const [a, b, normal] = await Promise.all([person(true), person(true), person(false)])
    const [sa, sn] = await Promise.all([lecture(a.id), lecture(normal.id)])
    const problems: string[] = []
    const tab = (p: typeof a, s: string) => {
      let draft: string | null = null
      return noteEditStore(noteEditBackend(p.client, s, (op, e) => problems.push(`${op} ${e.code}`)), { get: () => draft, set: v => { draft = v; return true }, clear: () => { draft = null } }, { waitMs: 50, retryMs: 1e6 })
    }
    const row = async (s: string) => (await a.client.from('note_edits').select('doc, updated_at').eq('session_id', s).maybeSingle()).data
    const one = tab(a, sa), two = tab(a, sa)
    await one.load(); await two.load()
    check(one.state().phase === 'ready' && one.state().sections === null, 'no changes yet')
    one.change(MINE, ORIGINAL)
    check(await one.flush() && same(readEdit((await row(sa))?.doc), tidy(MINE)), 'first save, awkward characters intact', await row(sa))
    one.change([{ ...MINE[0], points: [...MINE[0].points, 'half \uD83D emoji, a \u0000 nul'] }], ORIGINAL)
    check(await one.flush(), 'second save matches the row by its exact time, broken characters dropped', one.state().status)
    two.change([{ heading: 'Two', points: ['from the other tab'] }], ORIGINAL)
    check(!await two.flush() && two.state().status === 'conflict' && !!two.state().theirs?.[0].points.includes('ask Priya'), 'a second tab is told and overwrites nothing', two.state())
    await two.settle('mine')
    check(two.state().status === 'saved' && readEdit((await row(sa))?.doc)?.[0].heading === 'Two', 'and saves once it is told to')
    await one.refresh()
    check(one.state().sections?.[0].heading === 'Two', 'the first tab catches up')
    const fresh = tab(a, sa); await fresh.load()
    check(fresh.state().sections?.[0].heading === 'Two', 'changes are there after a reload')
    check(problems.length === 0, 'no unexpected database errors', problems)

    const huge = await noteEditBackend(a.client, sa, () => {}).update({ v: 1, sections: [{ heading: '', points: ['x'.repeat(400_100)] }] }, new Date().toISOString(), (await row(sa))!.updated_at)
    check(huge === 'too_long', 'the database’s size limit is recognised', huge)

    const other = noteEditBackend(b.client, sa, () => {})
    check((await other.read()).row === null, 'someone else cannot read them')
    check(await other.insert({ v: 1, sections: [] }, new Date().toISOString()) !== 'ok', 'or write to that lecture')
    check(await other.remove((await row(sa))!.updated_at) === 'clash' && !!(await row(sa)), 'or delete them')

    const server = (p: typeof a, s: string) => editedSections(p.client as never, s, p.id)
    await one.refresh(); one.change([...MINE, { heading: 'Alone', points: [] }], ORIGINAL); await one.flush()
    check(same((await server(a, sa)).sections, tidy(MINE)), 'the server reads the changed version, without the empty heading', await server(a, sa))
    const n = tab(normal, sn); await n.load(); n.change(MINE, ORIGINAL); await n.flush()
    check((await server(normal, sn)).sections === null, 'but not while the switch is off for that account')

    if (BASE) {
      const shared = await a.post('/api/notes/share', { sessionId: sa })
      const copy = async (id: string) => (await admin.from('shared_notes').select('sections').eq('id', id).single()).data?.sections
      check(shared.status === 200 && same(await copy(shared.id), tidy(MINE)), 'a share link carries the changed version', shared)
      const plain = await normal.post('/api/notes/share', { sessionId: sn })
      check(plain.status === 200 && same(await copy(plain.id), ORIGINAL), 'an account without the switch shares the original', plain)
      const g = await a.post('/api/groups', { action: 'create', name: 'Notes test' })
      const p = await a.post('/api/groups', { action: 'preview', groupId: g.id, sessionId: sa })
      check(p.status === 200 && same(p.sections, tidy(MINE)), 'a group preview shows the changed version', p)
      one.change([], ORIGINAL); await one.flush()
      check((await a.post('/api/notes/share', { sessionId: sa })).error === 'no_notes', 'everything deleted: nothing is shared, not the original')
      await a.post('/api/groups', { action: 'leave', groupId: g.id })
    } else console.log('SKIP sharing and groups: give the address of a running site')

    check(await one.revert() && !(await row(sa)), 'back to the original removes the row')
    const { data: s } = await a.client.from('sessions').select('summary').eq('id', sa).single()
    check(same(JSON.parse(s!.summary).sections, ORIGINAL), 'the original was never touched')
  } finally {
    for (const id of made) { const { error } = await admin.auth.admin.deleteUser(id); check(!error, 'account deleted', error?.message) }
    const { count } = await admin.from('sessions').select('id', { count: 'exact', head: true }).in('user_id', made)
    check(count === 0, 'nothing of theirs is left', count)
  }
  console.log(failures ? `${failures} failed` : 'all passed')
  process.exit(failures ? 1 : 0)
}
main().catch(e => { console.error('stopped:', (e as Error).message); process.exit(1) })
