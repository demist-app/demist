'use client'

// A calm Pro card on the dashboard, for people who have not paid.
//
// WHY (2026-11-29, tuned 2026-11-30). Free users were only ever shown Pro at a
// limit, and the user wanted them asked "relatively frequently". Research
// (RevenueCat 2026; practitioner write-ups on prompt fatigue) favours asking
// at the moment value is clearest over asking on a timer.
//
// ONE card, one message, the first of these that applies:
//   offer         an offer from the server (lib/proOffer.ts). After "Not now"
//                 it waits a day.
//   after_lecture right after a free user finishes a lecture, every lecture.
//   locking       a named lecture locks within a day. Once per lecture.
//   founders      until the price rise (owner decision 2026-12-27), also for
//                 people on a long trial, at most once every 24 hours.
//   launch        after it: once every 24 hours, only for someone who has
//                 recorded in the last 14 days.
// Always a card, never a modal or a Windows notification: people open Demist
// at the start of a lecture and must never be interrupted then. Apart from an
// offer, never shown while ProExpiryNotice owns the days around a trial's end.

import { useEffect, useState } from 'react'
import { capture } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { firstWeekEndsAt } from '@/lib/firstWeek'
import { lockingSoon, type LockCandidate } from '@/lib/lockingSoon'
import { useFoundersPrice } from '@/lib/priceChange'
import { PRICE_CHANGE_AT } from '@/lib/pricing'
import { offerCopy, type ProOffer } from '@/lib/proOffer'
import { PriceReminderButton } from '@/components/OfferEmailsToggle'

const LAST_SHOWN = 'demist_launch_pro_shown_at'
const OFFER_LATER = 'demist_pro_offer_later_at'
const LOCK_WARNED = 'demist_lock_warned'
const GAP_MS = 24 * 3_600_000
const ACTIVE_MS = 14 * 86_400_000
const EXPIRY_WINDOW_MS = 14 * 86_400_000

type Card = { kind: 'offer' | 'after_lecture' | 'locking' | 'founders' | 'launch'; title?: string; body?: string }

export function LaunchProCard({ onOpen, trigger, offer, sessions }: {
  onOpen: () => void
  trigger: 'launch' | 'after_lecture'
  /** undefined while it is being looked up. */
  offer: ProOffer | null | undefined
  /** Newest first. */
  sessions: LockCandidate[]
}) {
  const { loaded, source, lapsedAt, daysLeft, createdAt, freeHistoryDays } = useEntitlements()
  const [card, setCard] = useState<Card | null>(null)
  const [closed, setClosed] = useState(false)
  const price = useFoundersPrice(!!card && card.kind !== 'offer')
  const lastLectureAt = sessions[0]?.started_at ?? null

  useEffect(() => {
    if (card || closed || !loaded || offer === undefined || source === 'paid' || source === 'comped') return
    const show = (c: Card) => { setCard(c); capture('launch_pro_card_shown', { trigger: c.kind === 'offer' ? offer!.kind : c.kind }) }
    const now = Date.now()
    try {
      if (offer) {
        if (now - Number(localStorage.getItem(OFFER_LATER) || 0) >= GAP_MS) show({ kind: 'offer', ...offerCopy(offer) })
        return
      }
      if (source === 'free') {
        if (lapsedAt && now - new Date(lapsedAt).getTime() < EXPIRY_WINDOW_MS) return
        if (trigger === 'after_lecture') return show({ kind: 'after_lecture' })
        const lock = lockingSoon(sessions, freeHistoryDays, now)
        const warned: string[] = JSON.parse(localStorage.getItem(LOCK_WARNED) || '[]')
        if (lock && !warned.includes(lock.id)) {
          localStorage.setItem(LOCK_WARNED, JSON.stringify([...warned, lock.id].slice(-20)))
          return show({
            kind: 'locking', title: `${lock.name} locks ${lock.when}`,
            body: `Free keeps lectures for ${freeHistoryDays} days. Nothing is deleted, and Pro opens every lecture again.`,
          })
        }
      }
      if (trigger === 'after_lecture' || now - Number(localStorage.getItem(LAST_SHOWN) || 0) < GAP_MS) return
      if (now < PRICE_CHANGE_AT) {
        // The first-week offer and the end of a trial have their own messages.
        if (source === 'trial' && (firstWeekEndsAt(createdAt) || (daysLeft ?? 0) <= 3)) return
        localStorage.setItem(LAST_SHOWN, String(now))
        return show({ kind: 'founders' })
      }
      if (source !== 'free' || !lastLectureAt || now - new Date(lastLectureAt).getTime() > ACTIVE_MS) return
      localStorage.setItem(LAST_SHOWN, String(now))
      show({ kind: 'launch' })
    } catch { /* storage blocked: no card rather than one on every visit */ }
  }, [card, closed, loaded, offer, source, lapsedAt, daysLeft, createdAt, freeHistoryDays, trigger, sessions, lastLectureAt])

  if (!card || closed) return null
  const { kind } = card
  // Never a founders card without the real prices to put in it.
  if (kind === 'founders' && !price) return null

  const title = card.title ?? (kind === 'after_lecture' ? 'Keep this lecture, with full notes'
    : kind === 'founders' ? `Founders’ price: ${price!.today} a year until 31 January`
      : 'Keep every lecture, with notes for each one')
  const change = price ? ` ${price.today} a year until 31 January, then ${price.later}.` : ''
  const body = card.body ? card.body + (kind === 'locking' ? change : '')
    : kind === 'after_lecture' ? `Free keeps it for ${freeHistoryDays} days and writes notes for 3 lectures a month. Pro keeps it for good and writes notes for every lecture.${change}`
      : kind === 'founders' ? `Then it is ${price!.later}. Join before and yours stays at ${price!.today} when it renews.`
        : `Free keeps the last ${freeHistoryDays} days and writes notes for 3 lectures a month. Pro keeps them all.`
  const trackAs = kind === 'offer' && offer ? offer.kind : kind

  return (
    <div className="mx-4 sm:mx-6 mt-4 flex justify-center">
      <div className="w-full max-w-xl rounded-2xl px-4 py-3.5 dark:bg-white/[0.04] bg-white border dark:border-white/[0.08] border-black/[0.08]">
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-semibold dark:text-white text-gray-900 break-words">{title}</p>
            <p className="text-[12px] dark:text-white/60 text-gray-600 mt-0.5 leading-relaxed">{body}</p>
          </div>
          <button
            onClick={() => { capture('launch_pro_card_clicked', { trigger: trackAs }); onOpen() }}
            className="shrink-0 px-3.5 py-2 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[12px] font-semibold transition-[filter]"
          >
            See Pro
          </button>
          <button
            onClick={() => {
              capture('launch_pro_card_dismissed', { trigger: trackAs })
              if (kind === 'offer') try { localStorage.setItem(OFFER_LATER, String(Date.now())) } catch { /* fine */ }
              setClosed(true)
            }}
            aria-label="Not now"
            className="shrink-0 text-[12px] dark:text-white/50 text-gray-500 hover:underline underline-offset-2"
          >
            Not now
          </button>
        </div>
        {kind === 'founders' && <PriceReminderButton />}
      </div>
    </div>
  )
}
