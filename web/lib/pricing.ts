// Demist Pro's list prices, for STATIC copy: the FAQ, the home page's
// structured data, subject pages and emails. The paywall itself reads live
// prices from Stripe (stripe-prices edge function), which is the source of
// truth at checkout.
//
// If the Stripe prices change, change these in the same commit. They were
// hand-typed in five places before this existed, and structured data that
// disagrees with the checkout is exactly what an AI assistant will quote.
//
// The price rise (owner decision 2026-12-27): new customers pay more from
// 1 February 2027, everyone already paying keeps their price, and university
// licences stay at 19.99 per student (app/for-offices). Everything switches by
// itself: these read the clock, the pages rebuild hourly (app/layout.tsx), and
// stripe-checkout and stripe-prices hold the same date.
//
// Midday UTC, not midnight: "until 31 January" then holds in every time zone.
// Must match PRICE_CHANGE_AT in both edge functions.
export const PRICE_CHANGE_AT = Date.UTC(2027, 1, 1, 12)

const BEFORE = { monthly: 4.99, yearly: 19.99 }
const AFTER = { monthly: 14.99, yearly: 99.99 }

/** What the price becomes, for the emails sent before it does. */
export const NEXT_YEARLY_TEXT = '£99.99'

export const listPrice = (now = Date.now()) => now < PRICE_CHANGE_AT ? BEFORE : AFTER
const pounds = (n: number) => `£${n.toFixed(2)}`

// Getters, so a page rebuilt after the change quotes the new price.
export const PRO_PRICE_GBP = {
  get monthly() { return listPrice().monthly },
  get yearly() { return listPrice().yearly },
}
export const PRO_PRICE_TEXT = {
  get monthly() { return pounds(listPrice().monthly) },
  get yearly() { return pounds(listPrice().yearly) },
}

/** The dated notice for static copy, with a leading space. Empty once it has happened. */
export const priceChangeNote = (now = Date.now()) => now < PRICE_CHANGE_AT
  ? ` From 1 February 2027 new customers pay ${pounds(AFTER.monthly)} a month or ${pounds(AFTER.yearly)} a year. Anyone who joins before then keeps the price they joined at when it renews.`
  : ''
