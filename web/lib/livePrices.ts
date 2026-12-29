import { localPrice, type LivePrice } from './localPrice'

/** A live Stripe price in the buyer's own currency, or null if there is none. */
export function money(p: LivePrice | null | undefined): string | null {
  const local = localPrice(p ?? null)
  if (!local) return null
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: local.currency, minimumFractionDigits: 2 }).format(local.unitAmount / 100)
  } catch { return null }
}
