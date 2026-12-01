// GENERATED from web/lib/entitlementRules.ts by scripts/sync-shared.mjs. Do not edit here.
// The entitlement RULE, with no React and no 'use client', so server code
// (the Pro expiry email cron) applies exactly the rule the app does.
// entitlements.ts re-exports all of it; import from there in client code.
//
// Plan limits live in code, not the database, so changing a cap is a deploy
// rather than a migration. subscriptions.plan ('free' | 'pro', migration 004)
// records paid and comped Pro; the reverse trial below is derived from the
// account's creation date and needs no row at all.

export type Plan = 'free' | 'pro'
// Where a user's Pro comes from. Matters for everything around the decision
// moment: only 'comped' and 'trial' ever expire into free, and only 'paid' has
// a Stripe subscription behind it to manage.
export type PlanSource = 'paid' | 'comped' | 'trial' | 'free'

export const LIMITS: Record<Plan, {
  historyDays: number | null      // null = unlimited
  summariesPerWeek: number | null
  ankiExport: boolean
  // Full lecture notes (lib/makeNotes.ts). Free gets enough to use them for
  // the lectures that matter most; the server applies the same number
  // (backend/supabase/functions/lecture-notes), so change both together.
  notesPerMonth: number | null
  // Unlimited recording in the browser. The web trial (webTrial.ts) caps free
  // browser recording at 3 lifetime sessions because it bills per use; Pro
  // lifts that. Real cost is about $0.08-0.12 per lecture-hour (2026-10-02:
  // ~$0.04 term detection plus Groq transcription, which bills each 5s chunk
  // as 10s). The old $0.023 figure counted term detection only. A heavy
  // student (60 lecture-hours a month) costs about £5, so Pro roughly breaks
  // even at the top end; typical use is well under that. Added 2026-09-23 because the trial wall was
  // the clearest purchase intent in the product (someone who wants to keep
  // recording right now) and it could only send them to a free download:
  // Pro did not actually solve their problem, so it could not be offered.
  webRecordingUnlimited: boolean
}> = {
  // 7 days, not 30. Measured against real usage: at 30 days only 9 of 55
  // active users had anything locked behind Pro, and the median account is
  // 11 days old, so almost nobody ever reached the wall. At 7 it reaches 36
  // of 55. History is also the only lever that works on this user base -
  // every volume-based cap (recordings per month, summaries per week) keys
  // on usage nobody has yet: a 10/month recording cap would currently affect
  // two accounts, both internal.
  //
  // It is the safe lever to be aggressive with, too: shortening history
  // blocks nobody from recording, so activation is untouched. Only looking
  // backwards costs money, which is exactly the "keep your whole term" pitch
  // landing at the moment a student wants last week's lecture back.
  free: { historyDays: 7, summariesPerWeek: 10, ankiExport: false, notesPerMonth: 3, webRecordingUnlimited: false },
  pro:  { historyDays: null, summariesPerWeek: null, ankiExport: true, notesPerMonth: null, webRecordingUnlimited: true },
}

// Everything not listed above is free for everyone, permanently:
// live definitions, glossary, flashcards, every capture mode, consent features.

// ── Reverse trial ───────────────────────────────────────────────────────────
//
// Every account created from REVERSE_TRIAL_START gets full Pro for its first
// REVERSE_TRIAL_DAYS, then drops to free.
//
// Why 30 and not the 7 that was proposed: free already keeps 7 days of
// history, so 7 days of Pro from signup is indistinguishable from 7 days of
// free. Nothing is old enough to lock yet, the trial would end, and the user
// would notice no change at all. The decision moment only exists once their
// first lectures are older than a week; at 30 days the ending locks roughly
// three weeks of their own lectures, which is the thing Pro actually sells.
//
// Why not backdated to everyone: a clean cohort. Accounts from before this
// date never saw a trial, so they stay a comparison group rather than
// suddenly acquiring Pro they did not sign up with.
//
// Derived from auth.users.created_at rather than stored, so it needs no
// migration, cannot fall out of sync with a cron job, and ends on its own.
//
// 14 days from 2026-11-19. Of 73 accounts whose 30-day trial had ended by
// 2026-11-17, none was still recording when it ended and only 3 were after
// their first week, so the decision moment arrived after everyone had gone.
// 14 days still outlasts the 7 days free keeps, so the ending locks about a
// week of the student's own lectures. Accounts created before the change keep
// the 30 days they signed up with.
//
// 7 days from 2026-12-02 (owner decision 2026-12-01: 14 was too long; every
// purchase so far happened on the first day). Known trade-off: free keeps 7
// days of history, so the end of a 7-day trial locks no lectures; what it
// takes away is notes for every lecture, the browser limit and listen back.
// Accounts created before keep the 14 or 30 days they signed up with.
export const REVERSE_TRIAL_DAYS = 7
export const REVERSE_TRIAL_START = '2026-09-23T00:00:00Z'
export const SHORT_TRIAL_START = '2026-11-19T00:00:00Z'
export const WEEK_TRIAL_START = '2026-12-02T00:00:00Z'
const FORTNIGHT_TRIAL_DAYS = 14
const ORIGINAL_TRIAL_DAYS = 30
// The longest and shortest trial anyone can be on, for windows that must
// cover both (the expiry email cron).
export const TRIAL_DAYS_MAX = ORIGINAL_TRIAL_DAYS
export const TRIAL_DAYS_MIN = REVERSE_TRIAL_DAYS

// ── Free history ────────────────────────────────────────────────────────────
//
// Free keeps 3 days of lectures for accounts created from 2026-12-02, 7 for
// everyone before (owner decision 2026-12-01, alongside the 7-day trial). With
// 7 days of history a 7-day trial locked nothing when it ended; with 3, the
// end of the trial locks the lectures from its first four days. Existing free
// accounts keep 7 so nobody loses lectures they could already see.
// LIMITS.free.historyDays stays the older 7; use limitsFor / freeHistoryDaysFor.
export const SHORT_HISTORY_START = '2026-12-02T00:00:00Z'
export const NEW_FREE_HISTORY_DAYS = 3

export function freeHistoryDaysFor(userCreatedAt: string | null): number {
  return userCreatedAt && new Date(userCreatedAt) >= new Date(SHORT_HISTORY_START)
    ? NEW_FREE_HISTORY_DAYS
    : (LIMITS.free.historyDays ?? 7)
}

export function limitsFor(plan: Plan, userCreatedAt: string | null): typeof LIMITS[Plan] {
  return plan === 'pro' ? LIMITS.pro : { ...LIMITS.free, historyDays: freeHistoryDaysFor(userCreatedAt) }
}

export function trialDaysFor(userCreatedAt: string): number {
  const created = new Date(userCreatedAt)
  if (created >= new Date(WEEK_TRIAL_START)) return REVERSE_TRIAL_DAYS
  return created >= new Date(SHORT_TRIAL_START) ? FORTNIGHT_TRIAL_DAYS : ORIGINAL_TRIAL_DAYS
}

const DAY_MS = 86_400_000

export interface SubscriptionRow {
  plan: string
  current_period_end: string | null
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  // Set when Pro was bought in the iPhone app (migration 046, revenuecat-webhook).
  store_transaction_id?: string | null
  // Set when the comped row came from a university offer (migration 044).
  org_code?: string | null
}

/** A row someone pays for: through Stripe (web, Windows) or the App Store (iPhone). */
export function isPaidRow(sub: Pick<SubscriptionRow, 'stripe_subscription_id' | 'store_transaction_id'> | null | undefined): boolean {
  return !!(sub?.stripe_subscription_id || sub?.store_transaction_id)
}

export interface Entitlement {
  plan: Plan
  source: PlanSource
  // When the current Pro ends (trial/comped) or renews (paid). null for free.
  periodEnd: string | null
  daysLeft: number | null
  // When Pro most recently ENDED for someone now on free: the expiry of a
  // comped month or of the reverse trial. Drives the "your Pro just ended"
  // notice, which is the moment someone first sees their lectures lock.
  lapsedAt: string | null
  // The university offer behind a comped Pro, or null. Pro from an offer keeps
  // the browser recording cap (webTrial.ts): browser recording bills per
  // lecture-hour, while the desktop app costs us nothing per student.
  org?: string | null
}

function daysUntil(iso: string, now: Date): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / DAY_MS))
}

/**
 * The single rule for what a user is entitled to. Used by the hook below AND
 * by webTrial.ts's gate, so the UI and the gate cannot disagree about whether
 * someone has Pro - two copies of a rule in this codebase have drifted apart
 * twice already (the web trial counter, and isEligibleForSummary).
 */
export function resolveEntitlement(
  sub: SubscriptionRow | null,
  userCreatedAt: string | null,
  now: Date = new Date(),
): Entitlement {
  // current_period_end is the source of truth (migration 030), not the plan
  // column alone: a row can say 'pro' after its period has lapsed, and
  // checking the date means nothing needs a cron job to expire anyone.
  const subIsPro = sub?.plan === 'pro'
  const subCurrent = subIsPro && (!sub?.current_period_end || new Date(sub.current_period_end) > now)
  if (subCurrent) {
    // Offer Pro keeps the browser cap, except while the account's own reverse
    // trial would still lift it: claiming an offer must never take anything away.
    const orgCode = !isPaidRow(sub) && sub?.org_code ? sub.org_code : null
    const trialStillOn = !!userCreatedAt && new Date(userCreatedAt) >= new Date(REVERSE_TRIAL_START)
      && new Date(userCreatedAt).getTime() + trialDaysFor(userCreatedAt) * DAY_MS > now.getTime()
    return {
      org: orgCode && !trialStillOn ? orgCode : null,
      plan: 'pro',
      // A Stripe subscription id means someone paid. stripe_customer_id alone
      // does not: stripe-checkout writes it the moment checkout OPENS.
      source: isPaidRow(sub) ? 'paid' : 'comped',
      periodEnd: sub?.current_period_end ?? null,
      daysLeft: sub?.current_period_end ? daysUntil(sub.current_period_end, now) : null,
      lapsedAt: null,
    }
  }

  let trialEnd: Date | null = null
  if (userCreatedAt && new Date(userCreatedAt) >= new Date(REVERSE_TRIAL_START)) {
    trialEnd = new Date(new Date(userCreatedAt).getTime() + trialDaysFor(userCreatedAt) * DAY_MS)
    if (trialEnd > now) {
      return {
        plan: 'pro',
        source: 'trial',
        periodEnd: trialEnd.toISOString(),
        daysLeft: daysUntil(trialEnd.toISOString(), now),
        lapsedAt: null,
      }
    }
  }

  // Free. Record when Pro last ended, if it ever did, whichever is later.
  const endings = [
    subIsPro && sub?.current_period_end && !isPaidRow(sub) ? new Date(sub.current_period_end) : null,
    trialEnd,
  ].filter((d): d is Date => d !== null && d <= now)
  const lapsed = endings.length ? new Date(Math.max(...endings.map(d => d.getTime()))) : null
  return { plan: 'free', source: 'free', periodEnd: null, daysLeft: null, lapsedAt: lapsed?.toISOString() ?? null }
}

