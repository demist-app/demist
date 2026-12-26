'use client'

import { useEffect, useState } from 'react'
import { createClient } from './supabase'
import { localPrice, type LivePrice } from './localPrice'
import { PRICE_CHANGE_AT } from './pricing'

/** What stripe-prices returns. `next` is only there while a rise is coming. */
export interface LivePrices {
  month?: LivePrice
  year?: LivePrice
  next?: { from: string; month: LivePrice; year: LivePrice } | null
}

export function money(p: LivePrice | undefined): string | null {
  const local = localPrice(p ?? null)
  if (!local) return null
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: local.currency, minimumFractionDigits: 2 }).format(local.unitAmount / 100)
  } catch { return null }
}

/** "£19.99 a year until 31 January, then £99.99.", in the buyer's own currency,
 *  or null when no rise is coming or either price is missing. */
export function priceChangeLine(p: LivePrices | null | undefined, now = Date.now()): string | null {
  if (!p?.next || now >= PRICE_CHANGE_AT) return null
  const today = money(p.year), later = money(p.next.year)
  return today && later ? `${today} a year until 31 January, then ${later}.` : null
}

export function usePriceChangeLine(enabled: boolean): string | null {
  const [line, setLine] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled || Date.now() >= PRICE_CHANGE_AT) return
    let gone = false
    createClient().functions.invoke('stripe-prices').then(({ data }) => { if (!gone) setLine(priceChangeLine(data)) }).catch(() => {})
    return () => { gone = true }
  }, [enabled])
  return line
}
