// Returns the actual monthly/annual amounts so the frontend can show a real
// price instead of nothing. No auth required - prices aren't secret, they're
// shown to signed-out visitors on the landing page's pricing section too.
// Never hardcodes an amount here either, same reasoning as stripe-checkout:
// changing a price in the Stripe Dashboard should not require a redeploy.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import Stripe from 'https://esm.sh/stripe@17?target=deno'

const ALLOWED_ORIGINS = ['https://demist.app', 'https://www.demist.app', 'http://localhost:3000', 'http://localhost:3001']

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  }
}

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2024-06-20' })

// The first-week offer's coupon (see stripe-checkout), described so the page
// can show it. Not who qualifies: that is decided at checkout.
const FIRST_WEEK_COUPON = Deno.env.get('STRIPE_FIRST_WEEK_COUPON')

const PRICE_BY_INTERVAL: Record<string, string | undefined> = {
  month: Deno.env.get('STRIPE_PRICE_ID_MONTHLY'),
  year: Deno.env.get('STRIPE_PRICE_ID_ANNUAL'),
}

// The price rise (owner decision 2026-12-27): new customers pay GBP 14.99 a
// month or 99.99 a year from here on. Subscriptions keep the price they
// started on. Price ids are not secret. Must match web/lib/pricing.ts and
// stripe-checkout; midday UTC so "until 31 January" holds in every time zone.
const PRICE_CHANGE_AT = Date.UTC(2027, 1, 1, 12)
const NEXT_PRICES: Record<string, string> = {
  month: 'price_1Ur4Mi1Yz5yA5xMzI3s3aQCS',
  year: 'price_1Ur4Mj1Yz5yA5xMzawXsqoAw',
}

async function describe(ids: Record<string, string | undefined>) {
  return Object.fromEntries(await Promise.all(
    Object.entries(ids).map(async ([interval, id]) => {
      if (!id) return [interval, null] as const
      // With every currency it is sold in: Checkout charges a UK student in
      // pounds and a Greek one in euros, so the page has to be able to show
      // the same (lib/localPrice.ts).
      const price = await stripe.prices.retrieve(id, { expand: ['currency_options'] })
      const options: Record<string, number> = {}
      for (const [cur, o] of Object.entries(price.currency_options ?? {})) if (o.unit_amount != null) options[cur] = o.unit_amount
      return [interval, {
        unitAmount: price.unit_amount, currency: price.currency, options,
        student: /student/i.test(price.nickname ?? ''),
      }] as const
    }),
  ))
}

serve(async (req) => {
  const origin = req.headers.get('origin')
  const CORS = corsHeaders(origin)
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })

  try {
    const changed = Date.now() >= PRICE_CHANGE_AT
    // `next` is what the price becomes, so the page can give an honest, dated
    // notice in the buyer's own currency. Gone once the change has happened.
    const [now, next] = await Promise.all([
      describe(changed ? NEXT_PRICES : PRICE_BY_INTERVAL),
      changed ? null : describe(NEXT_PRICES).catch(e => {
        console.error('stripe-prices: next prices', (e as Error).message)
        return null
      }),
    ])
    let firstWeek = null
    if (FIRST_WEEK_COUPON) {
      try {
        const c = await stripe.coupons.retrieve(FIRST_WEEK_COUPON)
        if (c.valid) firstWeek = { amountOff: c.amount_off, percentOff: c.percent_off, currency: c.currency, duration: c.duration }
      } catch (e) {
        // A coupon that is missing or mistyped means no offer, not no prices.
        console.error('stripe-prices: first-week coupon', (e as Error).message)
      }
    }
    return new Response(JSON.stringify({
      ...now, firstWeek, next: next ? { from: new Date(PRICE_CHANGE_AT).toISOString(), ...next } : null,
    }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  } catch (e) {
    console.error('stripe-prices error:', e)
    return new Response(JSON.stringify({ error: 'prices_failed' }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }
})
