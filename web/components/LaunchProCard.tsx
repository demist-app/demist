'use client'

// A calm Pro card when the app opens, for people on the free plan.
//
// WHY (2026-11-29). Free users were only ever shown Pro at a limit: the
// first-week offer is gone after a week and ProExpiryNotice after 14 days
// from the trial ending, so most free users never saw Pro again. The user
// asked for a prompt on launch. It is a card, not a modal or a Windows
// notification, because people open Demist at the start of a lecture and must
// never be interrupted then; at most once every 3 days, and never while the
// other two notices are showing, so offers never stack.

import { useEffect, useState } from 'react'
import { capture } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'

const LAST_SHOWN = 'demist_launch_pro_shown_at'
const GAP_MS = 3 * 86_400_000
const EXPIRY_WINDOW_MS = 14 * 86_400_000

export function LaunchProCard({ onOpen }: { onOpen: () => void }) {
  const { loaded, source, lapsedAt } = useEntitlements()
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (!loaded || source !== 'free') return
    // ProExpiryNotice owns the 14 days after a trial ends.
    if (lapsedAt && Date.now() - new Date(lapsedAt).getTime() < EXPIRY_WINDOW_MS) return
    try {
      const last = Number(localStorage.getItem(LAST_SHOWN) || 0)
      if (Date.now() - last < GAP_MS) return
      localStorage.setItem(LAST_SHOWN, String(Date.now()))
    } catch { return }
    setShow(true)
    capture('launch_pro_card_shown', {})
  }, [loaded, source, lapsedAt])

  if (!show) return null

  return (
    <div className="mx-4 sm:mx-6 mt-4 flex justify-center">
      <div className="w-full max-w-xl rounded-2xl px-4 py-3.5 dark:bg-white/[0.04] bg-white border dark:border-white/[0.08] border-black/[0.08] flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-semibold dark:text-white text-gray-900">Keep every lecture, with notes for each one</p>
          <p className="text-[12px] dark:text-white/60 text-gray-600 mt-0.5 leading-relaxed">Free keeps the last 7 days and writes notes for 3 lectures a month. Pro keeps them all.</p>
        </div>
        <button
          onClick={() => { capture('launch_pro_card_clicked', {}); onOpen() }}
          className="shrink-0 px-3.5 py-2 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[12px] font-semibold transition-[filter]"
        >
          See Pro
        </button>
        <button
          onClick={() => { capture('launch_pro_card_dismissed', {}); setShow(false) }}
          aria-label="Not now"
          className="shrink-0 text-[12px] dark:text-white/50 text-gray-500 hover:underline underline-offset-2"
        >
          Not now
        </button>
      </div>
    </div>
  )
}
