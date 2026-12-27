'use server'

import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import type { SupabaseClient } from '@supabase/supabase-js'
import { newReviewEmail, sendEmail } from '@/lib/email'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabaseAdmin'

export type Sent = { ok: boolean; message: string }
const no = (message: string): Sent => ({ ok: false, message })
const FAILED = 'It did not send. Try again in a moment.'
const text = (f: FormData, k: string) => String(f.get(k) ?? '').replace(/\r\n/g, '\n').trim()

/** A review from anyone, signed in or not. Always saved as waiting: only
 *  approveReview (app/admin/reviews) can put it on the website. */
export async function sendReview(form: FormData): Promise<Sent> {
  try {
    // A box people cannot see. Bots fill it in, and are told it worked.
    if (text(form, 'website')) return { ok: true, message: '' }
    const quote = text(form, 'quote'), name = text(form, 'name'), detail = text(form, 'detail') || null
    if (!quote || !name) return no('Add your review and a name.')
    if (quote.length > 1000 || name.length > 80 || (detail?.length ?? 0) > 120) return no('That is too long. The review can be up to 1000 characters.')
    if (form.get('agree') !== 'on') return no('Tick the box to say we can show it.')

    const admin = createAdminClient()
    // The address itself is never stored, only a one-way mark of it (as in api/reports).
    const h = await headers()
    const ip = h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0] ?? 'none'
    const mark = createHash('sha256').update(`${process.env.SUPABASE_SERVICE_ROLE_KEY}:${ip}`).digest('hex').slice(0, 24)
    // A whole lecture hall can share one address, so this is not tiny.
    const { data: allowed, error: rErr } = await admin.rpc('check_rate_limit', { p_key: `review:${mark}`, p_max: 10, p_window_minutes: 60 })
    if (rErr) console.error('review: rate limit', rErr.code)
    if (rErr || !allowed) return no(rErr ? FAILED : 'Too many reviews from this connection. Try again in an hour.')

    const { data: { user } } = await (await createClient()).auth.getUser()
    const { error } = await admin.from('testimonials').insert({ quote, name, detail, shown: false, pending: true, sent_in: true, has_account: !!user })
    if (error) {
      console.error('review: save', error.code, error.message)
      return no(FAILED)
    }
    await tellOwner(admin).catch(e => console.error('review: email', (e as Error).message))
    return { ok: true, message: '' }
  } catch (e) {
    console.error('review:', (e as Error).message)
    return no(FAILED)
  }
}

/** At most one email an hour, however many arrive. The page lists them all. */
async function tellOwner(admin: SupabaseClient) {
  const { data: due } = await admin.rpc('check_rate_limit', { p_key: 'review-email', p_max: 1, p_window_minutes: 60 })
  if (!due) return
  const { data: owners } = await admin.from('site_admins').select('user_id')
  for (const { user_id } of owners ?? []) {
    const { data } = await admin.auth.admin.getUserById(user_id)
    if (!data.user?.email) continue
    const r = await sendEmail({ to: data.user.email, ...newReviewEmail(), tag: 'new-review' })
    if (!r.ok) console.error('review: email', r.error)
  }
}
