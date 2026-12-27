'use client'

// The offer this account has right now, if any (migration 054). The database
// decides, and stripe-checkout applies it, so this only has to describe it.
//   bonus_month  a year of Pro comes with an extra month free
//   month_10     10% off the first month

import { useEffect, useState } from 'react'
import { createClient } from './supabase'
import { endsText } from './firstWeek'

export type ProOffer = { kind: 'bonus_month' | 'month_10'; ends: Date }
export const FIRST_MONTH_PERCENT = 10

/** undefined while loading, null for no offer. */
export function useProOffer(): ProOffer | null | undefined {
  const [offer, setOffer] = useState<ProOffer | null | undefined>(undefined)
  useEffect(() => {
    let gone = false
    void (async () => {
      try {
        const { data } = await createClient().rpc('my_pro_offer').maybeSingle()
        const row = data as { kind: ProOffer['kind']; expires_at: string } | null
        if (!gone) setOffer(row ? { kind: row.kind, ends: new Date(row.expires_at) } : null)
      } catch { if (!gone) setOffer(null) }
    })()
    return () => { gone = true }
  }, [])
  return offer
}

export function offerCopy(o: ProOffer): { title: string; body: string } {
  return o.kind === 'bonus_month'
    ? { title: 'A free month, for using Demist so much', body: `Get a year of Pro and we add an extra month free, so you pay again in 13 months. This offer ${endsText(o.ends)}.` }
    : { title: `${FIRST_MONTH_PERCENT}% off your first month of Pro`, body: `Notes for every lecture, and every lecture kept. After that it is the normal monthly price, and you can cancel at any time. This offer ${endsText(o.ends)}.` }
}
