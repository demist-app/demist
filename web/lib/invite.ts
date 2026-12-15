'use client'

// Sharing a referral link (migration 045), used by Profile's InviteFriends and
// the after-lecture card, so the two can never offer different things.
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'

const TEXT = 'I use Demist for lectures. It shows what the lecturer says and explains hard words as they go. This link gets you Pro free for 30 days:'

/** This student's link, or null if referrals are unavailable. */
export async function inviteLink(): Promise<string | null> {
  const { data, error } = await createClient().rpc('my_referral_code')
  return error || typeof data !== 'string' ? null : `https://demist.app/r/${data}`
}

/** 'failed' means they closed the share sheet and there was no clipboard either. */
export async function shareInvite(link: string, from: 'profile' | 'after_lecture'): Promise<'shared' | 'copied' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Demist', text: TEXT, url: link })
      capture('referral_shared', { how: 'share_sheet', from })
      return 'shared'
    } catch { /* closed: fall back to copy */ }
  }
  try {
    await navigator.clipboard.writeText(`${TEXT} ${link}`)
    capture('referral_shared', { how: 'copy', from })
    return 'copied'
  } catch { return 'failed' }
}
