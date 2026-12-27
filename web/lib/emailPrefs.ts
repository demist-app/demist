// Whether a student wants Demist's study emails (reminders and the one-off
// "what's new" note), and the signed link that turns them off.
//
// Kept in the auth user's metadata (study_emails: false = off), not a table:
// it needs no migration, the student can change it from the app with
// auth.updateUser, and the admin API can read it alongside the email address
// the cron jobs already fetch. Server-only: the HMAC key is the service role
// key, which never reaches a browser.

import { createHmac, timingSafeEqual } from 'node:crypto'

// Straight to www: demist.app answers with a redirect, and mail clients do not
// reliably follow one for the one-click unsubscribe POST.
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.demist.app').replace('://demist.app', '://www.demist.app')

// Two kinds of email, two links. 'study' turns off everything, because that
// link has always promised no reminders or news; 'offers' stops only offers.
export type EmailKind = 'study' | 'offers'

function sign(userId: string, kind: EmailKind): string {
  return createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY ?? '')
    .update(`demist-${kind}-emails-off:${userId}`)
    .digest('base64url')
    .slice(0, 32)
}

export function unsubscribeUrl(userId: string, kind: EmailKind = 'study'): string {
  return `${APP_URL}/api/email/unsubscribe?u=${encodeURIComponent(userId)}&t=${sign(userId, kind)}${kind === 'offers' ? '&k=offers' : ''}`
}

export function validUnsubscribe(userId: string | null, token: string | null, kind: EmailKind = 'study'): boolean {
  if (!userId || !token || !process.env.SUPABASE_SERVICE_ROLE_KEY) return false
  const want = Buffer.from(sign(userId, kind))
  const got = Buffer.from(token)
  return want.length === got.length && timingSafeEqual(want, got)
}

export function studyEmailsOn(metadata: Record<string, unknown> | null | undefined): boolean {
  return metadata?.study_emails !== false
}

// Mail clients' one-click unsubscribe (RFC 8058): Gmail and Apple Mail show
// an "Unsubscribe" button for these headers, which is easier than the link.
/** Offer emails need a yes: told at sign-up without saying no, or turned on
 *  since. Unset means never asked, and never asked means no. */
export function offerEmailsOn(metadata: Record<string, unknown> | null | undefined): boolean {
  return metadata?.marketing_emails === true
}

export function unsubscribeHeaders(userId: string, kind: EmailKind = 'study'): Record<string, string> {
  return {
    'List-Unsubscribe': `<${unsubscribeUrl(userId, kind)}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }
}
