// Creates a Stripe Checkout Session for the authenticated user and returns
// its URL. The frontend never talks to Stripe directly and never sees a
// secret key - it POSTs { interval: 'month' | 'year' }, gets a URL back, and
// redirects to it. Actual pricing lives entirely in Stripe (the Price
// objects behind STRIPE_PRICE_ID_MONTHLY/STRIPE_PRICE_ID_ANNUAL): this
// function never hardcodes an amount, so changing the price is a Stripe
// Dashboard edit, not a redeploy.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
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

// First-week offer (2026-11-25): money off the first year for accounts under
// FIRST_WEEK_DAYS old. Every purchase so far happened on the day the person
// signed up (all 3 checkouts, 42 of 47 Pro screen views), so the offer meets
// people at the moment they are deciding. The amount lives on the Stripe
// coupon STRIPE_FIRST_WEEK_COUPON, so it changes without a deploy; unset, there
// is no offer anywhere. Must match web/lib/firstWeek.ts.
const FIRST_WEEK_DAYS = 7
const FIRST_WEEK_COUPON = Deno.env.get('STRIPE_FIRST_WEEK_COUPON')

// Pro offers (migration 054). The database decides who has one; this only
// applies it, and only to the plan it is for. bonus_month is stamped on the
// subscription and granted by stripe-webhook once the year is paid for.
const FIRST_MONTH_COUPON = 'FIRSTMONTH10'

const PRICE_BY_INTERVAL: Record<string, string | undefined> = {
  month: Deno.env.get('STRIPE_PRICE_ID_MONTHLY'),
  year: Deno.env.get('STRIPE_PRICE_ID_ANNUAL'),
}

// The price rise (owner decision 2026-12-27): new customers pay GBP 14.99 a
// month or 99.99 a year from here on. Subscriptions keep the price they
// started on. Price ids are not secret. Must match web/lib/pricing.ts and
// stripe-prices; midday UTC so "until 31 January" holds in every time zone.
const PRICE_CHANGE_AT = Date.UTC(2027, 1, 1, 12)
const NEXT_PRICES: Record<string, string> = {
  month: 'price_1Ur4Mi1Yz5yA5xMzI3s3aQCS',
  year: 'price_1Ur4Mj1Yz5yA5xMzawXsqoAw',
}

// Same origin used across every platform this app runs in - the desktop app
// (Windows Store, Mac beta) loads this exact deployed site inside Electron
// per its own architecture, so a checkout started there returns to the same
// URL and picks the session back up there too. No separate desktop path
// needed.
const APP_ORIGIN = 'https://www.demist.app'

serve(async (req) => {
  const origin = req.headers.get('origin')
  const CORS = corsHeaders(origin)

  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })

  const authHeader = req.headers.get('authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }
  const token = authHeader.slice(7)
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: `Bearer ${token}` } } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }

  try {
    const { interval } = await req.json()
    const priceId = (Date.now() < PRICE_CHANGE_AT ? PRICE_BY_INTERVAL : NEXT_PRICES)[interval]
    if (!priceId) {
      return new Response(JSON.stringify({ error: 'invalid_interval' }), {
        status: 400,
        headers: { ...CORS, 'Content-Type': 'application/json' },
      })
    }

    // Reuse the existing Stripe customer if this user has one (from a
    // previous checkout, even one that was abandoned) rather than minting a
    // new one every time - keeps Stripe's own customer list from
    // accumulating duplicates for the same real person.
    const { data: sub } = await supabase
      .from('subscriptions')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle()

    let customerId = sub?.stripe_customer_id ?? undefined
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email ?? undefined,
        metadata: { supabase_user_id: user.id },
      })
      customerId = customer.id
      // service_role, not the user's own JWT: this table's UPDATE grant for
      // `authenticated` was deliberately never given (migration 004/024 only
      // ever granted SELECT to that role) - a user rewriting their own
      // stripe_customer_id from the browser would be a real problem, so this
      // write goes through the admin client instead, same pattern as
      // stripe-webhook.
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
      // Compare-and-swap, not a bare update: two concurrent requests (a
      // double-click, or a retry after a network blip) can both read
      // stripe_customer_id as null above and both reach here, each having
      // already created its OWN Stripe customer. Scoping this write to
      // `.is('stripe_customer_id', null)` means only the first one to land
      // actually claims the row - the second gets back zero updated rows
      // and knows to fall back to whatever the first one wrote, rather than
      // silently overwriting it. Without this, the loser's checkout session
      // is bound to a customer id that never made it into the database, so
      // when it pays, stripe-webhook's `.eq('stripe_customer_id', ...)`
      // matches nothing and the plan never flips to 'pro' - with nothing in
      // the logs to explain why.
      const { data: claimed } = await admin
        .from('subscriptions')
        .update({ stripe_customer_id: customerId })
        .eq('user_id', user.id)
        .is('stripe_customer_id', null)
        .select('stripe_customer_id')
      if (!claimed || claimed.length === 0) {
        const { data: existing } = await admin
          .from('subscriptions')
          .select('stripe_customer_id')
          .eq('user_id', user.id)
          .maybeSingle()
        if (existing?.stripe_customer_id) customerId = existing.stripe_customer_id
        // else: genuinely no row for this user, which existing product
        // invariants say can't happen (handle_new_user creates one) - fall
        // through with our own customerId rather than blocking checkout on it.
      }
    }

    // Embedded, not hosted: the frontend renders this session's client_secret
    // inline via @stripe/react-stripe-js instead of redirecting the page to
    // checkout.stripe.com. Matters most in the desktop app, whose window
    // treats any top-level navigation off its own origin as "leaving the
    // app" (main.js's will-navigate handler hands it to the OS browser
    // instead) - a full-page redirect there looked like checkout dumping the
    // user out to a different website entirely. Embedded Checkout's iframe
    // is same-page content, not a navigation, so none of that ever fires.
    // redirect_on_completion defaults to 'if_required': a normal card
    // payment completes via the onComplete callback with no redirect at
    // all; return_url only gets used for the rare payment method that
    // inherently requires one (some bank redirects).
    // Decided here from the account's own creation date, never from anything
    // the page sends, so it cannot be claimed late.
    const inFirstWeek = Date.now() - Date.parse(user.created_at) < FIRST_WEEK_DAYS * 86_400_000
    const offers = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    // An offer that cannot be looked up must never stop someone paying.
    const { data: offer, error: offerErr } = await offers.rpc('pro_offer_for', { p_user: user.id }).maybeSingle()
    if (offerErr) console.error('stripe-checkout: offer lookup', offerErr.message)
    const kind = (offer as { kind?: string } | null)?.kind
    const bonusMonth = kind === 'bonus_month' && interval === 'year'
    const coupon = FIRST_WEEK_COUPON && interval === 'year' && inFirstWeek ? FIRST_WEEK_COUPON
      : kind === 'month_10' && interval === 'month' ? FIRST_MONTH_COUPON : null
    const discounts = coupon ? [{ coupon }] : undefined
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      ui_mode: 'embedded',
      customer: customerId,
      line_items: [{ price: priceId, quantity: 1 }],
      ...(discounts ? { discounts } : {}),
      return_url: `${APP_ORIGIN}/profile?checkout=success`,
      client_reference_id: user.id,
      subscription_data: {
        metadata: { supabase_user_id: user.id, ...(bonusMonth ? { offer: 'bonus_month' } : coupon === FIRST_MONTH_COUPON ? { offer: 'month_10' } : {}) },
      },
    })
    // After the session exists: this is what "opened checkout" means. The
    // first time counts, so opening it again does not restart the clock.
    const { error: startErr } = await offers.from('checkout_starts').upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true })
    if (startErr) console.error('stripe-checkout: checkout_starts', startErr.message)

    return new Response(JSON.stringify({ clientSecret: session.client_secret }), {
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  } catch (e) {
    console.error('stripe-checkout error:', e)
    return new Response(JSON.stringify({ error: 'checkout_failed' }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' },
    })
  }
})
