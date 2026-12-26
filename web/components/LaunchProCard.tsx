'use client'

// A calm Pro card on the dashboard, for people on the free plan.
//
// WHY (2026-11-29, tuned 2026-11-30). Free users were only ever shown Pro at a
// limit, and the user wanted them asked "relatively frequently". Research
// (RevenueCat 2026; practitioner write-ups on prompt fatigue) favours asking
// at the moment value is clearest over asking on a timer, so there are two
// triggers:
//   after_lecture: right after a free user finishes a lecture, every lecture.
//   launch: when the app opens, at most once every 24 hours, and only for
//     someone who has recorded in the last 14 days (nagging a lapsed user
//     gains nothing and annoys).
// Always a card, never a modal or a Windows notification: people open Demist
// at the start of a lecture and must never be interrupted then. Never shown
// while ProExpiryNotice owns the 14 days after a trial ends, so offers never stack.

import { useEffect, useState } from 'react'
import { capture } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { usePriceChangeLine } from '@/lib/priceChange'

const LAST_SHOWN = 'demist_launch_pro_shown_at'
const GAP_MS = 24 * 3_600_000
const ACTIVE_MS = 14 * 86_400_000
const EXPIRY_WINDOW_MS = 14 * 86_400_000

export function LaunchProCard({ onOpen, trigger, lastLectureAt }: {
  onOpen: () => void
  trigger: 'launch' | 'after_lecture'
  /** started_at of the most recent lecture, or null for none. */
  lastLectureAt: string | null
}) {
  const { loaded, source, lapsedAt, freeHistoryDays } = useEntitlements()
  const [show, setShow] = useState(false)
  const change = usePriceChangeLine(show)

  useEffect(() => {
    if (!loaded || source !== 'free') return
    if (lapsedAt && Date.now() - new Date(lapsedAt).getTime() < EXPIRY_WINDOW_MS) return
    if (trigger === 'launch') {
      if (!lastLectureAt || Date.now() - new Date(lastLectureAt).getTime() > ACTIVE_MS) return
      try {
        const last = Number(localStorage.getItem(LAST_SHOWN) || 0)
        if (Date.now() - last < GAP_MS) return
        localStorage.setItem(LAST_SHOWN, String(Date.now()))
      } catch { return }
    }
    setShow(true)
    capture('launch_pro_card_shown', { trigger })
  }, [loaded, source, lapsedAt, trigger, lastLectureAt])

  if (!show) return null

  const title = trigger === 'after_lecture'
    ? 'Keep this lecture, with full notes'
    : 'Keep every lecture, with notes for each one'
  const body = trigger === 'after_lecture'
    ? `Free keeps it for ${freeHistoryDays} days and writes notes for 3 lectures a month. Pro keeps it for good and writes notes for every lecture.`
    : `Free keeps the last ${freeHistoryDays} days and writes notes for 3 lectures a month. Pro keeps them all.`

  return (
    <div className="mx-4 sm:mx-6 mt-4 flex justify-center">
      <div className="w-full max-w-xl rounded-2xl px-4 py-3.5 dark:bg-white/[0.04] bg-white border dark:border-white/[0.08] border-black/[0.08] flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-semibold dark:text-white text-gray-900">{title}</p>
          <p className="text-[12px] dark:text-white/60 text-gray-600 mt-0.5 leading-relaxed">{body}{change ? ` ${change}` : ''}</p>
        </div>
        <button
          onClick={() => { capture('launch_pro_card_clicked', { trigger }); onOpen() }}
          className="shrink-0 px-3.5 py-2 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[12px] font-semibold transition-[filter]"
        >
          See Pro
        </button>
        <button
          onClick={() => { capture('launch_pro_card_dismissed', { trigger }); setShow(false) }}
          aria-label="Not now"
          className="shrink-0 text-[12px] dark:text-white/50 text-gray-500 hover:underline underline-offset-2"
        >
          Not now
        </button>
      </div>
    </div>
  )
}
