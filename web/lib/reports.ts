import { createHmac, timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { sendEmail } from '@/lib/email'

// Reports about shared notes and study groups (migration 053). Every report is
// saved, then emailed to us with a private link that shows what was reported
// and can take it down. Server only.

type Admin = ReturnType<typeof createAdminClient>
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.demist.app').replace('://demist.app', '://www.demist.app')

const sign = (id: string) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').update(`demist-report:${id}`).digest('base64url')
export function validReportKey(id: string, key: string | null): boolean {
  if (!key || !process.env.SUPABASE_SERVICE_ROLE_KEY) return false
  const want = Buffer.from(sign(id)), got = Buffer.from(key)
  return want.length === got.length && timingSafeEqual(want, got)
}
// After the #, so the key is never in a server log.
export const reportUrl = (id: string) => `${APP_URL}/reports/${id}#${sign(id)}`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export async function fileReport(admin: Admin, r: {
  reason: string; about: string; groupId?: string | null; lectureId?: string | null; shareId?: string | null; reporterId?: string | null; contact?: string | null
}): Promise<string | null> {
  const { data, error } = await admin.from('content_reports').insert({
    group_id: r.groupId ?? null, lecture_id: r.lectureId ?? null, share_id: r.shareId ?? null, reporter_id: r.reporterId ?? null,
    contact: r.contact || null, about: r.about.slice(0, 300), reason: r.reason,
  }).select('id').single()
  if (error || !data) { console.error('report:', error?.code, error?.message); return null }
  const id = data.id as string, url = reportUrl(id)
  const lines = [`About: ${r.about}`, `From: ${r.contact || (r.reporterId ? 'someone signed in to Demist' : 'someone without an account')}`]
  // Saved first: a mail failure must not lose a report.
  const mail = await sendEmail({
    to: 'hello@demist.app', subject: 'Demist report: please look at this today', tag: 'content_report',
    text: `${lines.join('\n')}\n\n${r.reason}\n\nSee it, and take it down if needed:\n${url}\n\nIf someone may be in danger, call 999. Keep this link private.`,
    html: `<p>${lines.map(esc).join('<br>')}</p><p style="white-space:pre-wrap">${esc(r.reason)}</p><p><a href="${url}">See it, and take it down if needed</a></p><p>If someone may be in danger, call 999. Keep this link private.</p>`,
  })
  if (!mail.ok) console.error('report: email', mail.error)
  return id
}
