import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchEntitlement, resolveEntitlement, type Entitlement, type SubscriptionRow } from '@/lib/entitlements'
import { isElectronNative } from '@/lib/electronNative'
import { detectDesktopPlatform, isMobileUA, type DesktopPlatform } from '@/lib/platform'

// Caps FREE recording in the browser. The cap exists because browser
// recording pays real per-use OpenAI/Groq cost (see the detect-terms and
// transcribe edge functions) while the desktop app is on-device and free, so
// a free user is pointed at the desktop app once the trial is used up.
//
// Pro lifts it (LIMITS.webRecordingUnlimited in entitlements.ts). Originally
// this was platform-only and independent of plan, and that turned out to be a
// dead end at exactly the wrong moment: the trial wall is where someone most
// wants to keep recording, and it could only offer a free download because Pro
// did not solve their problem. A paying user covers their own usage many times
// over at the measured ~$0.023 per lecture-hour.
//
// Still separate from subscription.ts's dormant recordings_per_month gate,
// which is a different lever (a monthly cap on everyone) and stays off.
export const WEB_TRIAL_ENABLED = true

// Lifetime, not monthly: the point is "try it, then install the real app",
// not "come back next month for more". Lives in code, not the database, so
// tuning this is a deploy, same reasoning as subscription.ts's LIMITS.
//
// Lowered from 5 to 3 (2026-09-17) to push desktop conversion sooner. Not
// lower than 3, deliberately: unlike the history limit, this one blocks
// recording outright, and only 16 of 44 users who record ever produce a
// single term. Cutting to 1-2 would wall people off before the product has
// demonstrably worked for them, which loses the marginal user rather than
// converting them.
export const WEB_TRIAL_RECORDING_LIMIT = 3

// Only for accounts from before BROWSER_DEMO_START (entitlementRules.ts), whose
// free week ends by 2027-01-09; delete FREE_WEEK_* after that. Newer accounts
// get the 3 recordings in their free week too.
// The free week lifts the 3-recording cap but is not unlimited: 5 hours of
// browser recording, then the same wall (2026-12-15: we stay on Groq's free
// tier, so extra chunks fall back to OpenAI at about $0.36 an hour). That
// bounds one free week at about $1.80. Nobody had passed 3 hours in 30 days
// when this was set. Paid Pro has no limit. Only checked when a recording or
// import starts; the limit on a lecture in progress is FREE_LECTURE_MINUTES.
// Counted in transcribe calls, the thing that costs money: one per ~7.7s of
// speech, measured 2026-12-15 (so quiet stretches do not count).
export const FREE_WEEK_WEB_HOURS = 5
const FREE_WEEK_WEB_CALLS = Math.round(FREE_WEEK_WEB_HOURS * 3600 / 7.7)

// A free browser recording stops here, saved like any other (2026-12-16, the
// user's decision). Groq's free tier was cut to 100 requests a day for the
// whole account, so nearly all browser recording now runs on OpenAI at about
// $0.36 an hour, and until then every hour of it came from people who do not
// pay. On the 60 days before, this would have taken 46 hours down to 12 and
// stopped 56 of 137 lectures early.
// Applies during the free week too, since that is when most of it happens.
export const FREE_LECTURE_MINUTES = 10
export const FREE_LECTURE_WARN_MINUTES = 8

// Uploads on the website: one, ever, of up to FREE_LECTURE_MINUTES, for the same
// people (2027-01-01). transcribe-audio enforces it; this is what the page says.
/** 'left' or 'used' for people who do not pay, null for no limit. */
export async function freeUploadState(supabase: SupabaseClient, userId: string): Promise<'left' | 'used' | null> {
  if (!await confirmLectureCapped(supabase, userId)) return null
  const { data } = await supabase.from('usage_events').select('event_type').eq('user_id', userId)
    .in('event_type', ['import_transcribe', 'import_transcribe_failed']).limit(10)
  const rows = data ?? []
  return rows.some(r => r.event_type === 'import_transcribe') || rows.length >= 3 ? 'used' : 'left'
}

/** Does FREE_LECTURE_MINUTES apply to this person here? Paid and gifted Pro,
 *  internal testers and the desktop app are never cut off. */
export function lectureCapped(ent: Pick<Entitlement, 'source' | 'org'>, exempt: boolean): boolean {
  if (!WEB_TRIAL_ENABLED || isElectronNative() || exempt) return false
  return ent.source === 'free' || ent.source === 'trial' || !!ent.org
}

/**
 * The same question asked of the database, shortly before a lecture would be
 * stopped. Any failed read answers "not capped": cutting off someone who pays
 * because of a bad connection is far worse than a longer free recording.
 * (fetchEntitlement cannot be used: it reads a failed query as "free".)
 */
export async function confirmLectureCapped(supabase: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const [sub, profile, auth] = await Promise.all([
      supabase.from('subscriptions').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('web_trial_exempt').eq('id', userId).maybeSingle(),
      supabase.auth.getSession(),
    ])
    if (sub.error || profile.error || !auth.data.session) return false
    const ent = resolveEntitlement(sub.data as SubscriptionRow | null, auth.data.session.user.created_at ?? null)
    return lectureCapped(ent, !!profile.data?.web_trial_exempt)
  } catch {
    return false
  }
}

/** Where the modal can send this visitor. */
export function trialPlatform(): TrialPlatform | undefined {
  return isMobileUA() ? 'mobile' : detectDesktopPlatform() ?? undefined
}

// 'mobile' is not a DesktopPlatform (there is no phone build to send anyone
// to) but it IS a distinct wall: the CTA has to say "on your laptop" rather
// than offering a download the device cannot run.
export type TrialPlatform = DesktopPlatform | 'mobile'

/**
 * How many free browser recordings are left, or null when this visitor has no
 * cap at all.
 *
 * Exported and used by BOTH the gate below and the dashboard's counter,
 * because they drifted three separate ways while they were two copies of the
 * same rule: the counter was computed once on mount and never again (so it
 * still said "3 left" after a recording), it did not know about
 * web_trial_exempt (migration 036, so exempt testers watched a countdown that
 * meant nothing), and it hid itself on mobile, which is capped. One function,
 * no round trips, nothing to keep in sync.
 *
 * null means "no cap": the desktop app, or an exempt or paying account. The UI uses that to tell "unlimited here" apart from "none
 * left", which 0 would not distinguish.
 */
export function trialRemaining(sessionCount: number, exempt: boolean): number | null {
  if (!WEB_TRIAL_ENABLED) return null
  if (isElectronNative()) return null
  if (exempt) return null
  return Math.max(0, WEB_TRIAL_RECORDING_LIMIT - sessionCount)
}

export interface TrialGateResult {
  allowed: boolean
  reason?: string
  // 'lecture': this recording was just stopped at FREE_LECTURE_MINUTES.
  // Otherwise a new recording was refused.
  // 'upload': a recording file was refused on the Import page.
  kind?: 'lecture' | 'upload'
  remaining?: number
  platform?: TrialPlatform
}

// Counts existing `sessions` rows directly - no schema change needed. Counts
// every session regardless of capture_mode or how it was created: a user who
// already has desktop recordings isn't relying on the web trial to begin
// with, so the extra precision of a platform column isn't worth a migration
// for this.
export async function checkWebTrialLimit(supabase: SupabaseClient, userId: string): Promise<TrialGateResult> {
  if (!WEB_TRIAL_ENABLED) return { allowed: true }
  // The desktop app itself: never limited, regardless of plan.
  if (isElectronNative()) return { allowed: true }
  // Mobile is capped (2026-09-20). It was previously exempt on the grounds
  // that there is nowhere to send a phone user, which is true but was the
  // wrong conclusion: it made phones the LEAST restricted surface on the one
  // path that bills per use, for a platform that is explicitly not a target.
  // A phone user still has a laptop, so the download pitch survives; it just
  // has to be phrased for a different device.
  //
  // Linux and Chromebooks are capped too since 2027-01-01: the browser is a
  // demo everywhere, because it is the part that bills per use.
  const platform = trialPlatform()

  // Both in parallel: the exemption is rare, so making every normal user wait
  // on a second round trip to discover they are not exempt would be the wrong
  // trade.
  const [{ count }, { data: profile }, entitlement] = await Promise.all([
    // A saved copy of a classmate's notes is not a recording.
    supabase.from('sessions').select('id', { count: 'exact', head: true }).eq('user_id', userId).or('source.is.null,source.neq.shared_copy'),
    supabase.from('profiles').select('web_trial_exempt').eq('id', userId).maybeSingle(),
    // The same resolver the UI uses, so the gate and the upgrade prompt can
    // never disagree about whether someone has Pro.
    fetchEntitlement(supabase, userId),
  ])

  // Internal testing only (migration 036). Every internal account is over the
  // cap, including the ones on Pro at the time, which meant the web recording
  // path could not be smoke-tested at all. Kept separate from Pro on purpose:
  // an internal testing flag should not depend on anyone's plan.
  const used = count ?? 0
  // Pro (paid, comped or reverse trial) lifts the browser cap, exactly like
  // the testing exemption does. Before 2026-09-23 it did not, which meant the
  // trial wall - the moment someone most wants to keep recording - could only
  // offer a free download, because Pro did not solve their problem.
  // Pro from a university offer is the exception: it keeps the cap (see
  // Entitlement.org), which points those students at the free desktop app.
  const remaining = trialRemaining(used, !!profile?.web_trial_exempt || entitlement.browserUnlimited)
  if (entitlement.source === 'trial' && entitlement.browserUnlimited && !profile?.web_trial_exempt) {
    // A failed count must never stop a lecture, so it reads as zero.
    const { count: calls } = await supabase.from('usage_events')
      .select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('event_type', 'transcribe')
    if ((calls ?? 0) >= FREE_WEEK_WEB_CALLS) {
      return {
        allowed: false,
        platform,
        remaining: 0,
        reason: `You've used the ${FREE_WEEK_WEB_HOURS} hours of browser recording in your free week.`,
      }
    }
  }
  // null means no cap applies to this visitor at all.
  if (remaining === null) return { allowed: true }

  if (remaining <= 0) {
    return {
      allowed: false,
      platform,
      remaining: 0,
      reason: platform === 'mobile'
        ? `You've used all ${WEB_TRIAL_RECORDING_LIMIT} free recordings in your phone's browser.`
        : `You've used all ${WEB_TRIAL_RECORDING_LIMIT} free recordings in the browser.`,
    }
  }
  return { allowed: true, platform, remaining }
}
