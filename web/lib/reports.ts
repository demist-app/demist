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
  // Saved first: a mail failure must not lose a report. Plain wording and an
  // unalarming subject, so it is not taken for spam.
  const mail = await toUs(`New report in Demist (${id.slice(0, 8)})`, [
    'Someone used the report button in Demist.',
    `What it is about: ${r.about}\nWho sent it: ${r.contact || (r.reporterId ? 'someone signed in to Demist' : 'someone without an account')}`,
    `What they wrote:\n${r.reason}`,
    `Open the report:\n${url}`,
    'The page shows what was reported and has the buttons to take it down. If someone may be in danger, call 999 first. Please do not forward this email: anyone with the link can open the report.',
  ])
  if (!mail.ok) console.error('report: email', mail.error)
  return id
}

function toUs(subject: string, parts: string[]) {
  const link = (t: string) => esc(t).replace(/https:\/\/\S+/g, u => u.startsWith(`${APP_URL}/reports/`) ? `<a href="${u}">${u.split('#')[0]}</a>` : u).replace(/\n/g, '<br>')
  return sendEmail({ to: 'hello@demist.app', subject, tag: 'content_report', text: parts.join('\n\n'), html: parts.map(p => `<p>${link(p)}</p>`).join('') })
}

/** The daily reminder (app/api/cron/open-reports). */
export async function remindOpenReports(admin: Admin, dry = false): Promise<{ open: number; sent: boolean; error?: string }> {
  const { data, error } = await admin.from('content_reports').select('id, about, created_at').is('closed_at', null).order('created_at').limit(50)
  if (error) { console.error('report reminder:', error.code); return { open: 0, sent: false, error: 'read_failed' } }
  if (!data.length || dry) return { open: data.length, sent: false }
  const mail = await toUs(`${data.length} open ${data.length === 1 ? 'report' : 'reports'} in Demist`, [
    'These reports are still waiting for a decision. We promise an answer within 2 working days.',
    ...data.map(r => `${new Date(r.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' })}: ${r.about}\n${reportUrl(r.id)}`),
  ])
  if (!mail.ok) { console.error('report reminder: email', mail.error); return { open: data.length, sent: false, error: 'email_failed' } }
  return { open: data.length, sent: true }
}
