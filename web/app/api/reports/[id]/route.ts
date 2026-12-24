import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { validReportKey } from '@/lib/reports'
import type { NotesSection } from '@/lib/lectureNotes'

// What the private link in a report email opens: the report, what it is about,
// and the buttons. The key in the link is for this one report, and everything
// acted on must belong to what was reported.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Admin = ReturnType<typeof createAdminClient>
class Refuse extends Error { constructor(public code: string, public status = 400) { super(code) } }
function ok<T>(r: { data: T; error: { code?: string; message?: string } | null }): T {
  if (r.error) { console.error('reports:', r.error.code, r.error.message); throw new Refuse('failed', 500) }
  return r.data
}
const refused = (e: unknown) => {
  if (e instanceof Refuse) return NextResponse.json({ error: e.code }, { status: e.status })
  console.error('reports:', (e as Error)?.message)
  return NextResponse.json({ error: 'failed' }, { status: 500 })
}

async function open(req: NextRequest, id: string) {
  if (!UUID.test(id) || !validReportKey(id, req.headers.get('x-report-key'))) throw new Refuse('not_found', 404)
  const admin = createAdminClient()
  const r = ok(await admin.from('content_reports').select('id, group_id, lecture_id, share_id, about, reason, contact, reporter_id, created_at, closed_at').eq('id', id).maybeSingle())
  if (!r) throw new Refuse('not_found', 404)
  return { admin, r }
}

const plain = (s: unknown) => (Array.isArray(s) ? s as NotesSection[] : []).map(x => ({ heading: x.heading, points: x.points }))

async function view(admin: Admin, r: Awaited<ReturnType<typeof open>>['r']) {
  const decisions = ok(await admin.from('report_decisions').select('action, note, decided_by, created_at').eq('report_id', r.id).order('created_at')) ?? []
  const share = r.share_id ? ok(await admin.from('shared_notes').select('title, sections, reminders, hidden_at, user_id').eq('id', r.share_id).maybeSingle()) : null
  const group = r.group_id ? ok(await admin.from('study_groups').select('name, hidden_at, study_group_members(user_id, shown_name, role)').eq('id', r.group_id).maybeSingle()) : null
  // A report about one lecture shows that lecture; one about the group shows them all.
  let q = admin.from('group_lectures').select('id, title, held_at, hidden_at, group_contributions(id, user_id, sections, reminders), group_requests!group_requests_lecture_id_fkey(id, group_request_points(id, user_id, body))').eq('group_id', r.group_id ?? '00000000-0000-0000-0000-000000000000')
  if (r.lecture_id) q = q.eq('id', r.lecture_id)
  const lectures = r.group_id ? ok(await q.order('held_at', { ascending: false }).limit(200)) ?? [] : []
  const asks = r.group_id && !r.lecture_id ? ok(await admin.from('group_requests').select('id, title').eq('group_id', r.group_id).eq('kind', 'lecture')) ?? [] : []
  const members = (group?.study_group_members ?? []) as { user_id: string; shown_name: string | null; role: string }[]
  const nameOf = new Map(members.map(m => [m.user_id, m.shown_name]))
  const people = [...new Set([...(share ? [share.user_id as string] : []), ...members.map(m => m.user_id), ...lectures.flatMap(l => l.group_contributions.map(c => c.user_id as string))])]
  const blocked = new Set((people.length ? ok(await admin.from('sharing_blocks').select('user_id').in('user_id', people)) ?? [] : []).map(b => b.user_id as string))
  const who = (u: string) => ({ name: nameOf.get(u) || 'A classmate', blocked: blocked.has(u) })
  return {
    about: r.about, reason: r.reason, contact: r.contact, signedIn: !!r.reporter_id, at: r.created_at, closedAt: r.closed_at, decisions,
    share: share && { title: share.title, sections: plain(share.sections), reminders: share.reminders, hidden: !!share.hidden_at, blocked: blocked.has(share.user_id as string) },
    group: group && { name: group.name, hidden: !!group.hidden_at, names: members.map(m => m.shown_name || 'A classmate'), asks: asks.map(a => a.title) },
    lectures: lectures.map(l => ({
      id: l.id, title: l.title, hidden: !!l.hidden_at,
      notes: l.group_contributions.map(c => ({ id: c.id, sections: plain(c.sections), reminders: c.reminders, ...who(c.user_id as string) })),
      points: l.group_requests.flatMap(x => x.group_request_points).map(p => ({ id: p.id, text: p.body, ...who(p.user_id as string) })),
    })),
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { admin, r } = await open(req, (await ctx.params).id)
    return NextResponse.json(await view(admin, r), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return refused(e) }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { admin, r } = await open(req, (await ctx.params).id)
    const b = (await req.json().catch(() => null) ?? {}) as Record<string, unknown>
    const by = String(b.by ?? '').trim().slice(0, 100), note = String(b.note ?? '').trim().slice(0, 2000)
    if (!by) throw new Refuse('name_needed')
    const target = typeof b.target === 'string' && UUID.test(b.target) ? b.target : null
    const action = String(b.action ?? '')
    const now = new Date().toISOString()

    const lecture = async (id: string | null) => {
      const l = id && r.group_id ? ok(await admin.from('group_lectures').select('id, title').eq('id', id).eq('group_id', r.group_id).maybeSingle()) : null
      if (!l || (r.lecture_id && l.id !== r.lecture_id)) throw new Refuse('not_found', 404)
      return l
    }
    const contribution = async () => {
      const c = target ? ok(await admin.from('group_contributions').select('id, user_id, lecture_id').eq('id', target).maybeSingle()) : null
      if (!c) throw new Refuse('not_found', 404)
      return { ...c, lecture: await lecture(c.lecture_id as string) }
    }
    const point = async () => {
      const p = target ? ok(await admin.from('group_request_points').select('id, user_id, group_requests(lecture_id)').eq('id', target).maybeSingle()) : null
      if (!p) throw new Refuse('not_found', 404)
      return { ...p, lecture: await lecture((p.group_requests as unknown as { lecture_id: string }).lecture_id) }
    }
    const block = async (userId: string, on: boolean) => {
      // Their shared links stop working too while this is on (lib/sharedNotes.ts).
      if (on) ok(await admin.from('sharing_blocks').upsert({ user_id: userId, report_id: r.id }))
      else ok(await admin.from('sharing_blocks').delete().eq('user_id', userId))
    }

    let said: string
    switch (action) {
      case 'hide_share': case 'show_share': {
        if (!r.share_id) throw new Refuse('bad_request')
        ok(await admin.from('shared_notes').update({ hidden_at: action === 'hide_share' ? now : null }).eq('id', r.share_id))
        said = action === 'hide_share' ? 'Took down the shared notes' : 'Put the shared notes back'
        break
      }
      case 'block_sharer': case 'unblock_sharer': {
        const s = r.share_id ? ok(await admin.from('shared_notes').select('user_id').eq('id', r.share_id).maybeSingle()) : null
        if (!s) throw new Refuse('not_found', 404)
        await block(s.user_id as string, action === 'block_sharer')
        said = action === 'block_sharer' ? 'Stopped the person who shared it from sharing' : 'Let the person who shared it share again'
        break
      }
      case 'hide_group': case 'show_group': {
        if (!r.group_id) throw new Refuse('bad_request')
        ok(await admin.from('study_groups').update({ hidden_at: action === 'hide_group' ? now : null }).eq('id', r.group_id))
        said = action === 'hide_group' ? 'Closed the whole group' : 'Opened the group again'
        break
      }
      case 'hide_lecture': case 'show_lecture': {
        const l = await lecture(target)
        ok(await admin.from('group_lectures').update({ hidden_at: action === 'hide_lecture' ? now : null }).eq('id', l.id))
        said = `${action === 'hide_lecture' ? 'Took down' : 'Put back'} the lecture "${l.title}"`
        break
      }
      case 'delete_notes': {
        const c = await contribution()
        ok(await admin.from('group_contributions').delete().eq('id', c.id))
        said = `Deleted one person's notes from "${c.lecture.title}"`
        break
      }
      case 'delete_point': {
        const p = await point()
        ok(await admin.from('group_request_points').delete().eq('id', p.id))
        said = `Deleted one added point from "${p.lecture.title}"`
        break
      }
      case 'block_notes': case 'unblock_notes': {
        await block((await contribution()).user_id as string, action === 'block_notes')
        said = action === 'block_notes' ? 'Stopped the person who wrote the notes from sharing' : 'Let the person who wrote the notes share again'
        break
      }
      case 'block_point': case 'unblock_point': {
        await block((await point()).user_id as string, action === 'block_point')
        said = action === 'block_point' ? 'Stopped the person who wrote the point from sharing' : 'Let the person who wrote the point share again'
        break
      }
      case 'close': {
        if (!note) throw new Refuse('note_needed')
        ok(await admin.from('content_reports').update({ closed_at: now }).eq('id', r.id))
        said = 'Finished'
        break
      }
      case 'reopen': {
        ok(await admin.from('content_reports').update({ closed_at: null }).eq('id', r.id))
        said = 'Opened the report again'
        break
      }
      default: throw new Refuse('bad_request')
    }
    ok(await admin.from('report_decisions').insert({ report_id: r.id, action: said.slice(0, 300), note: note || null, decided_by: by }))
    const fresh = ok(await admin.from('content_reports').select('id, group_id, lecture_id, share_id, about, reason, contact, reporter_id, created_at, closed_at').eq('id', r.id).single())
    return NextResponse.json(await view(admin, fresh!))
  } catch (e) { return refused(e) }
}
