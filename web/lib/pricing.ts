// Demist Pro's list prices, for STATIC copy: the FAQ, the home page's
// structured data, subject pages and emails. The paywall itself reads live
// prices from Stripe (stripe-prices edge function), which is the source of
// truth at checkout.
//
// If the Stripe prices change, change these in the same commit, and the price
// ids in both edge functions (stripe-checkout, stripe-prices). They were
// hand-typed in five places before this existed, and structured data that
// disagrees with the checkout is exactly what an AI assistant will quote.
//
// Raised from 4.99 and 19.99 on 2026-12-29 (owner decision; first planned for
// 1 February 2027 and brought forward). Subscriptions keep the price they
// started on, and university licences stay at 19.99 per student
// (app/for-offices).
const pounds = (n: number) => `£${n.toFixed(2)}`

export const PRO_PRICE_GBP = { monthly: 14.99, yearly: 99.99 }
export const PRO_PRICE_TEXT = { monthly: pounds(PRO_PRICE_GBP.monthly), yearly: pounds(PRO_PRICE_GBP.yearly) }
