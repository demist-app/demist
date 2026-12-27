// Offer emails, daily (owner decision 2026-12-27). One person gets at most one
// a week, and only ever:
//   offer          the offer the database has given them (migration 054)
//   founders       once, that the price rises after 31 January
//   founders_last  once, in the last 4 days before it does
//
// Never emails: anyone who has not agreed (lib/emailPrefs.ts offerEmailsOn),
// guests, internal accounts, anyone known to be under 18, anyone who has ever
// paid or has Pro from elsewhere, or anyone in their first week (the app
// shows them the first-week offer).
//
// ?dry=1 reports what it would send. OFFER_EMAILS_DISABLED=true stops it.

import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { sendEmail, proOfferEmail, foundersEmail } from '@/lib/email'
import { ageFromDob } from '@/lib/age'
import { isPaidRow } from '@/lib/entitlementRules'
import { offerEmailsOn, unsubscribeUrl, unsubscribeHeaders } from '@/lib/emailPrefs'
import { PRICE_CHANGE_AT } from '@/lib/pricing'
import { captureServer } from '@/lib/serverCapture'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const DAY_MS = 86_400_000
const GAP_DAYS = 7
const LAST_CALL_DAYS = 4
const MAX_PER_RUN = 200

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const live = process.env.OFFER_EMAILS_DISABLED !== 'true' && new URL(req.url).searchParams.get('dry') !== '1'
  const now = Date.now()
  const sb = createAdminClient()
  const skipped: Record<string, number> = {}
  const skip = (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1 }

  type U = { id: string; email: string; meta: Record<string, unknown> }
  const agreed: U[] = []
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) return NextResponse.json({ error: `listUsers: ${error.message}` }, { status: 500 })
    for (const u of data.users) {
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>
      if (u.is_anonymous || !u.email) { skip('no_email'); continue }
      if (!offerEmailsOn(meta)) { skip('not_agreed'); continue }
      if (now - Date.parse(u.created_at) < 7 * DAY_MS) { skip('first_week'); continue }
      const last = typeof meta.last_offer_email_at === 'string' ? Date.parse(meta.last_offer_email_at) : 0
      if (now - last < GAP_DAYS * DAY_MS) { skip('emailed_recently'); continue }
      agreed.push({ id: u.id, email: u.email, meta })
    }
    if (data.users.length < 1000) break
  }
  if (!agreed.length) return NextResponse.json({ live, planned: 0, skipped })

  const ids = agreed.map(u => u.id)
  const [{ data: profiles, error: pErr }, { data: subs, error: sErr }, { data: offers, error: oErr }] = await Promise.all([
    sb.from('profiles').select('id, is_internal, date_of_birth').in('id', ids),
    sb.from('subscriptions').select('user_id, plan, current_period_end, stripe_subscription_id, store_transaction_id').in('user_id', ids),
    sb.from('pro_offers').select('user_id, kind, emailed_at').in('user_id', ids),
  ])
  const err = pErr ?? sErr ?? oErr
  if (err) return NextResponse.json({ error: `lookup: ${err.code}` }, { status: 500 })
  const profile = new Map((profiles ?? []).map(p => [p.id as string, p]))
  const sub = new Map((subs ?? []).map(s => [s.user_id as string, s]))
  const emailed = new Set((offers ?? []).filter(o => o.emailed_at).map(o => `${o.user_id}:${o.kind}`))

  const results: Record<string, number> = {}
  const tally = (k: string) => { results[k] = (results[k] ?? 0) + 1 }
  let planned = 0
  for (const u of agreed) {
    if (planned >= MAX_PER_RUN) { skip('run_cap'); continue }
    const p = profile.get(u.id), s = sub.get(u.id)
    if (p?.is_internal) { skip('internal'); continue }
    const age = ageFromDob(p?.date_of_birth as string | null)
    if (age !== null && age < 18) { skip('under_18'); continue }
    const pro = s?.plan === 'pro' && (!s.current_period_end || Date.parse(s.current_period_end as string) > now)
    if (pro || isPaidRow(s as Parameters<typeof isPaidRow>[0])) { skip('has_pro'); continue }

    // Asking starts the offer's 7 days, so a dry run must not ask.
    const { data } = live ? await sb.rpc('pro_offer_for', { p_user: u.id }).maybeSingle() : { data: null }
    const offer = data as { kind: 'bonus_month' | 'month_10'; expires_at: string } | null
    const unsub = unsubscribeUrl(u.id, 'offers')
    const left = PRICE_CHANGE_AT - now
    let mail: { subject: string; html: string; text: string }, tag: string, mark: Record<string, unknown> = {}
    if (offer && !emailed.has(`${u.id}:${offer.kind}`) && Date.parse(offer.expires_at) - now > 1.5 * DAY_MS) {
      tag = `offer_${offer.kind}`
      mail = proOfferEmail({ kind: offer.kind, ends: new Date(offer.expires_at), unsubUrl: unsub })
    } else if (left > 0 && left <= LAST_CALL_DAYS * DAY_MS && !u.meta.founders_last_at) {
      tag = 'founders_last'; mark = { founders_last_at: new Date(now).toISOString() }
      mail = foundersEmail({ last: true, unsubUrl: unsub })
    } else if (left > LAST_CALL_DAYS * DAY_MS && !u.meta.founders_first_at) {
      tag = 'founders'; mark = { founders_first_at: new Date(now).toISOString() }
      mail = foundersEmail({ last: false, unsubUrl: unsub })
    } else { skip('nothing_to_say'); continue }
    planned++
    if (!live) { tally(`would_send_${tag}`); continue }

    // Claimed first, so a crash or a second run cannot send it twice.
    const { error: claimErr } = await sb.auth.admin.updateUserById(u.id, { user_metadata: { ...u.meta, ...mark, last_offer_email_at: new Date(now).toISOString() } })
    if (claimErr) { tally('claim_failed'); continue }
    const sent = await sendEmail({ to: u.email, subject: mail.subject, html: mail.html, text: mail.text, tag, headers: unsubscribeHeaders(u.id, 'offers') })
    if (!sent.ok) {
      const undo = Object.fromEntries(Object.keys(mark).map(k => [k, null]))
      await sb.auth.admin.updateUserById(u.id, { user_metadata: { ...u.meta, ...undo, last_offer_email_at: u.meta.last_offer_email_at ?? null } })
      tally('send_failed')
      continue
    }
    if (tag.startsWith('offer_')) {
      const { error } = await sb.from('pro_offers').update({ emailed_at: new Date(now).toISOString() }).eq('user_id', u.id).eq('kind', offer!.kind)
      if (error) console.error('pro_offers emailed_at:', error.message)
    }
    await captureServer(u.id, 'offer_email_sent', { kind: tag })
    tally(tag)
  }
  return NextResponse.json({ live, planned, results, skipped })
}
