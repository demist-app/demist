'use client'

// "Know someone in that lecture?" right after a lecture that worked.
//
// WHY (2026-12-15): give-a-month-get-a-month was live for 18 days on Profile
// only. 31 students had a link and no friend had ever joined through one. The
// moment someone is likely to mention Demist is as a lecture ends, with
// classmates beside them.
//
// Only for people LaunchProCard is not speaking to (free accounts see that
// one), and not in the days ProExpiryNotice owns, so cards never stack. At
// most once a week, and never again once they have shared.

import { useEffect, useState } from 'react'
import { capture } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { inviteLink, shareInvite } from '@/lib/invite'

const KEY = 'demist_invite_card'   // last shown (ms), or 'shared'
const GAP_MS = 7 * 86_400_000

// The review and summary screens can cover this card moments after it appears,
// which unmounts it. Without this it would count as shown, and stay away for a
// week, when nobody had seen it.
let openThisVisit = false

export function AfterLectureInvite() {
  const { loaded, source, daysLeft } = useEntitlements()
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!loaded || source === 'free') return
    if (source !== 'paid' && daysLeft !== null && daysLeft <= (source === 'trial' ? 3 : 7)) return
    try {
      const last = localStorage.getItem(KEY)
      if (last === 'shared' || (!openThisVisit && Date.now() - Number(last || 0) < GAP_MS)) return
    } catch { return }
    let cancelled = false
    inviteLink().then(url => {
      if (cancelled || !url) return
      try { localStorage.setItem(KEY, String(Date.now())) } catch { /* shown again next time */ }
      setLink(url)
      if (!openThisVisit) capture('invite_card_shown', {})
      openThisVisit = true
    }).catch(() => {})
    return () => { cancelled = true }
  }, [loaded, source, daysLeft])

  if (!link) return null

  const share = async () => {
    const result = await shareInvite(link, 'after_lecture')
    if (result === 'failed') return
    openThisVisit = false
    try { localStorage.setItem(KEY, 'shared') } catch { /* fine */ }
    if (result === 'copied') setCopied(true)
    else setLink(null)
  }

  return (
    <div className="mx-4 sm:mx-6 mt-4 flex justify-center">
      <div className="w-full max-w-xl rounded-2xl px-4 py-3.5 dark:bg-white/[0.04] bg-white border dark:border-white/[0.08] border-black/[0.08] flex items-center gap-3">
        <div className="flex-1 min-w-0" aria-live="polite">
          <p className="text-[14px] font-semibold dark:text-white text-gray-900">Know someone in that lecture?</p>
          <p className="text-[12px] dark:text-white/60 text-gray-600 mt-0.5 leading-relaxed">
            {copied
              ? 'Copied. Paste it in your class chat.'
              : 'Send them Demist and they get Pro free for 30 days. After their first lecture of 10 minutes or more, you get a month too.'}
          </p>
        </div>
        {!copied && (
          <button
            onClick={share}
            className="shrink-0 px-3.5 py-2 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[12px] font-semibold transition-[filter]"
          >
            Share link
          </button>
        )}
        <button
          onClick={() => { if (!copied) capture('invite_card_dismissed', {}); openThisVisit = false; setLink(null) }}
          className="shrink-0 text-[12px] dark:text-white/50 text-gray-500 hover:underline underline-offset-2"
        >
          {copied ? 'Done' : 'Not now'}
        </button>
      </div>
    </div>
  )
}
