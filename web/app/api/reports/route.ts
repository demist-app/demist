import { createHash } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { fileReport } from '@/lib/reports'

// Reporting shared notes, or a group from its invite page. Open to anyone: a
// lecturer who finds their material here has no account. People inside a group
// report through app/api/groups instead.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ID = /^[A-Za-z0-9_-]{16,40}$/
const refuse = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null) as Record<string, unknown> | null
  const reason = (typeof b?.reason === 'string' ? b.reason : '').trim().slice(0, 1000)
  const contact = (typeof b?.contact === 'string' ? b.contact : '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const shareId = typeof b?.shareId === 'string' && ID.test(b.shareId) ? b.shareId : null
  const code = typeof b?.inviteCode === 'string' && ID.test(b.inviteCode) ? b.inviteCode : null
  if (!reason || (!shareId && !code)) return refuse('bad_request', 400)

  const admin = createAdminClient()
  // The address itself is never stored, only a one-way mark of it for an hour.
  const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'none'
  const mark = createHash('sha256').update(`${process.env.SUPABASE_SERVICE_ROLE_KEY}:${ip}`).digest('hex').slice(0, 24)
  const { data: allowed, error: rErr } = await admin.rpc('check_rate_limit', { p_key: `report:${mark}`, p_max: 10, p_window_minutes: 60 })
  if (rErr) console.error('report: rate limit', rErr.code)   // never a reason to turn a report away
  else if (!allowed) return refuse('rate_limited', 429)

  const { data: t, error } = shareId
    ? await admin.from('shared_notes').select('id, title').eq('id', shareId).maybeSingle()
    : await admin.from('study_groups').select('id, title:name').eq('invite_code', code!).maybeSingle()
  if (error) return refuse('failed', 500)
  if (!t) return refuse('not_found', 404)
  const id = await fileReport(admin, {
    reason, contact, about: `${shareId ? 'Shared notes' : 'Group'}: ${t.title}`,
    ...(shareId ? { shareId } : { groupId: t.id as string }),
  })
  return id ? NextResponse.json({ ok: true }) : refuse('failed', 500)
}
