'use client'

// Two different jobs depending on PRO_LIVE (subscription.ts): pre-launch,
// this is a waitlist. Once Pro actually has real Stripe checkout wired up
// and PRO_LIVE flips true, it's a real upgrade prompt - kept in one
// component because every existing call site (Anki export, history cap,
// packs cap, the post-session nudge) just wants "show the Pro pitch here"
// and shouldn't need to know or care which era it's showing.

import { useState, useEffect, useMemo, useRef } from 'react'
import { loadStripe } from '@stripe/stripe-js'
import { EmbeddedCheckoutProvider, EmbeddedCheckout } from '@stripe/react-stripe-js'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { PRO_LIVE } from '@/lib/subscription'
import { useEntitlements } from '@/lib/entitlements'
import { AddEmailForm } from '@/components/AddEmailForm'
import { getDemistNative, noSelling } from '@/lib/electronNative'
import { notesEngine } from '@/lib/makeNotes'
import { firstWeekEndsAt, offerAmount, endsText, type FirstWeekCoupon } from '@/lib/firstWeek'
import { localPrice, type LivePrice } from '@/lib/localPrice'
import { useProOffer, offerCopy, FIRST_MONTH_PERCENT } from '@/lib/proOffer'

// Led by what builds up over a term, not by volume. "Unlimited summaries" sold
// a cap nobody was near (4 summary calls across all users in two days), and
// UK students have NotebookLM free until 31 December, which covers the
// after-the-lecture study tools. What nothing else does is keep the whole term
// together from the live lecture onwards, so that is the pitch. Every claim
// here is something that exists: history filters by module, the glossary
// searches, browser recording is uncapped for Pro (entitlements.ts).
const PRO_POINTS = [
  'Every lecture from your term, kept and sorted by module',
  'Record in the browser with no limit',
  'Export your flashcards to Anki',
]

// Only where it exists: the desktop app from 1.0.11 (lib/lectureAudio.ts).
// Second, because hearing the lecture again is the thing students asked for.
const LISTEN_BACK_POINT = 'Listen back to your lectures, kept on your computer'
// First, because notes are what students asked for and what free only gives a
// few of. Not shown in a desktop app too old to make them.
const NOTES_POINT = 'Full notes from every lecture, made from the transcript'
const proPoints = () => [
  ...(notesEngine() ? [NOTES_POINT] : []),
  ...(getDemistNative()?.lectureAudio ? [LISTEN_BACK_POINT] : []),
  ...PRO_POINTS,
]

// Loaded once at module scope, same pattern Stripe's own docs use - calling
// loadStripe() again on every render/reopen would inject a second copy of
// Stripe.js.
// .catch(() => null) rather than letting it reject: loadStripe() rejects when
// js.stripe.com cannot be fetched, and at module scope that is an unhandled
// rejection before any component has mounted to catch it. Resolving to null is
// also the shape EmbeddedCheckoutProvider already understands as "no Stripe".
const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY).catch(() => null)
  : null

type PriceInfo = { unitAmount: number; currency: string } | null
type Prices = { month: LivePrice; year: LivePrice; firstWeek?: FirstWeekCoupon }

function formatPrice(p: PriceInfo): string | null {
  if (!p?.unitAmount) return null
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: p.currency, minimumFractionDigits: 2 })
      .format(p.unitAmount / 100)
  } catch {
    return `$${(p.unitAmount / 100).toFixed(2)}`
  }
}

export function PaywallModal(props: { source: string; onClose: () => void }) {
  return noSelling() ? <NotSoldHere {...props} /> : <CheckoutModal {...props} />
}

// The Mac App Store app. No price, no button and no address to buy at.
function NotSoldHere({ source, onClose }: { source: string; onClose: () => void }) {
  useEffect(() => { capture('paywall_not_sold_here', { source }) }, [source])
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center px-4 dark:bg-black/60 bg-black/30"
      role="dialog"
      aria-modal="true"
      aria-labelledby="not-sold-title"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="w-full max-w-sm p-6 space-y-3 dark:bg-[#1a1328] bg-white border dark:border-white/[0.08] border-black/[0.12] rounded-[28px] shadow-2xl">
        <p id="not-sold-title" className="text-[17px] font-bold">This is part of Demist Pro</p>
        <p className="text-[14px] leading-relaxed text-gray-600">Pro isn&apos;t sold in the Mac app. If your account already has Pro, it works here as soon as you sign in. Recording, explanations and your glossary are free.</p>
        <button autoFocus onClick={onClose} className="w-full min-h-11 rounded-xl bg-brand-600 text-white text-[14px] font-semibold">OK</button>
      </div>
    </div>
  )
}

function CheckoutModal({
  source,
  onClose,
}: {
  source: string          // which gate triggered this, e.g. 'anki_export'
  onClose: () => void
}) {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'already'>('idle')
  const [checkoutInterval, setCheckoutInterval] = useState<'month' | 'year'>('year')
  const { source: source_, daysLeft } = useEntitlements()
  const proOffer = useProOffer()
  // Open on the plan the offer is for, unless they have already chosen.
  const choseRef = useRef(false)
  useEffect(() => {
    if (proOffer?.kind === 'month_10' && !choseRef.current) setCheckoutInterval('month')
  }, [proOffer])
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [checkoutError, setCheckoutError] = useState(false)
  const [clientSecret, setClientSecret] = useState<string | null>(null)
  // Ad blockers and privacy extensions block js.stripe.com on common
  // blocklists. Before this, the guard below was `stripePromise && ...` - and
  // a Promise object is always truthy, rejected or not - so a blocked user got
  // a client secret, mounted the provider, and stared at a 420px blank white
  // box at the exact moment they were trying to pay. Silent failure on the one
  // screen where it costs money.
  const [stripeBlocked, setStripeBlocked] = useState(false)
  const [prices, setPrices] = useState<Prices | null>(null)
  const [openedAt] = useState(() => Date.now())
  // Guests ("Start without an account") add an email before paying, so Pro
  // lives on an account they can get back into after a reinstall and that we
  // can reach. A desktop guest reached the card form on 2026-11-11 with no
  // email at all; had they paid, nobody could have restored it for them.
  const [isGuest, setIsGuest] = useState(false)
  const [askingEmail, setAskingEmail] = useState(false)
  const [createdAt, setCreatedAt] = useState<string | null>(null)
  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => { setIsGuest(data.user?.is_anonymous === true); setCreatedAt(data.user?.created_at ?? null) }).catch(() => {})
  }, [])

  // Closing without paying, and at which stage. Before 2026-11-11 nothing was
  // recorded here, so someone who opened the card form and backed out looked
  // identical to someone whose form never loaded: a guest on the desktop app
  // (where there is no session replay) started checkout and left eleven
  // seconds later, and there was no way to tell which.
  const dismiss = (how: 'close_button' | 'backdrop') => {
    capture('paywall_closed', {
      source,
      stage: clientSecret ? 'card_form' : askingEmail ? 'email' : 'plans',
      secs_open: Math.round((Date.now() - openedAt) / 1000),
      how,
    })
    onClose()
  }

  // Resolve once, on mount: did Stripe.js actually load? A null means the
  // script never arrived, which in practice means it was blocked.
  useEffect(() => {
    if (!stripePromise) return
    let cancelled = false
    stripePromise.then(stripe => {
      if (cancelled || stripe) return
      setStripeBlocked(true)
      capture('stripe_js_blocked', { source })
    })
    return () => { cancelled = true }
  }, [source])

  useEffect(() => {
    // Distinct event name once this is a real purchase opportunity, per the
    // P2 brief's own instrumentation ask - paywall_shown (pre-launch) keeps
    // its existing history rather than being silently renamed out from
    // under it.
    capture(PRO_LIVE ? 'paywall_viewed' : 'paywall_shown', { source })
    if (!PRO_LIVE) {
      const sb = createClient()
      Promise.all([
        sb.auth.getSession(),
        sb.from('pro_waitlist').select('id').maybeSingle(),
      ]).then(([{ data: { session } }, { data: row }]) => {
        if (session?.user?.email) setEmail(session.user.email)
        if (row) setState('already')
      })
      return
    }
    // No auth required by the function itself (see its own comment on why),
    // but every call site of this modal lives behind the (app) layout's
    // session gate anyway, so invoke() always has a JWT to attach.
    createClient().functions.invoke('stripe-prices').then(({ data }) => {
      if (data) setPrices({ ...data, month: data.month, year: data.year })
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])

  // Both in the buyer's own currency (lib/localPrice.ts), so what is shown is
  // what Checkout will charge.
  const month = useMemo(() => localPrice(prices?.month ?? null), [prices])
  const year = useMemo(() => localPrice(prices?.year ?? null), [prices])
  const savingsPct = useMemo(() => {
    if (!month || !year || month.currency !== year.currency) return null
    const pct = 100 - (year.unitAmount / (month.unitAmount * 12)) * 100
    return pct > 1 ? Math.round(pct) : null
  }, [month, year])

  const startCheckout = async () => {
    if (checkoutLoading) return
    setCheckoutLoading(true)
    setCheckoutError(false)
    try {
      const sb = createClient()
      const { data, error } = await sb.functions.invoke('stripe-checkout', { body: { interval: checkoutInterval } })
      if (error || !data?.clientSecret) { setCheckoutError(true); setCheckoutLoading(false); return }
      capture('paywall_checkout_started', { source, interval: checkoutInterval, first_week_offer: checkoutInterval === 'year' && !!offerText, offer: activeOffer })
      setClientSecret(data.clientSecret)
    } catch {
      setCheckoutError(true)
      setCheckoutLoading(false)
    }
  }

  const onContinue = () => {
    if (isGuest) {
      setAskingEmail(true)
      capture('paywall_email_asked', { source })
      return
    }
    void startCheckout()
  }

  const handleComplete = () => {
    capture('paywall_converted', { source, interval: checkoutInterval })
    onClose()
    // A hard navigation, not router.push: AppNav's useEntitlements() fetches
    // once on mount with no refresh trigger, so a client-side SPA navigation
    // would leave it (and the upgrade pill it renders) reading stale
    // pre-purchase state until something else remounted it. Same reasoning
    // as the existing window.location.replace calls on sign-in/out.
    window.location.href = '/profile?checkout=success'
  }

  // Same endpoint as the landing page, so a join from here is confirmed the
  // same way. It used to upsert directly with the anon key; that grant is gone
  // (migration 026) and a row written from a browser could never be verified
  // anyway - there is no token and no email behind it.
  const join = async () => {
    if (!email.trim()) return
    setState('saving')
    try {
      const res = await fetch('/api/waitlist/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), source }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setState('idle'); return }
      capture('paywall_waitlist_requested', { source, outcome: data?.status ?? 'sent' })
      setState(data?.status === 'already_verified' ? 'already' : 'done')
    } catch {
      setState('idle')
    }
  }

  const monthText = formatPrice(month)
  const yearText = formatPrice(year)
  // Labelled from the Stripe price itself: the 19.99 plan is the student price
  // for everyone (agreed 2026-11-25), the 99.99 one since 2026-12-29 is not.
  const studentPrice = !!prices?.year?.student
  const firstWeekEnd = firstWeekEndsAt(createdAt)
  // Percentage coupons only on screen: an amount off would need the right
  // amount for every currency, and showing the wrong one is worse than none.
  const offer = firstWeekEnd && year && prices?.firstWeek?.percentOff ? offerAmount(year.unitAmount, prices.firstWeek) : null
  const offerText = offer !== null && year ? formatPrice({ unitAmount: offer, currency: year.currency }) : null
  const shownYearText = offerText ?? yearText
  const activeOffer = proOffer && proOffer.kind === (checkoutInterval === 'year' ? 'bonus_month' : 'month_10') ? proOffer.kind : null
  const firstMonthText = proOffer?.kind === 'month_10' && month
    ? formatPrice({ unitAmount: Math.round(month.unitAmount * (1 - FIRST_MONTH_PERCENT / 100)), currency: month.currency }) : null
  const selectedPriceText = checkoutInterval === 'year' ? shownYearText : firstMonthText ?? monthText

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center px-4 pb-4 sm:pb-0 dark:bg-black/60 bg-black/30"
      style={{ backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }}
      role="dialog"
      aria-modal="true"
      onClick={e => { if (e.target === e.currentTarget) dismiss('backdrop') }}
    >
      <div
        className="w-full max-w-md dark:bg-[#1a1328] bg-[#FFFFFF] border dark:border-white/[0.08] border-black/[0.12] rounded-[28px] shadow-2xl overflow-y-auto overscroll-contain"
        style={{ maxHeight: '90vh' }}
      >
        <div className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 dark:bg-brand-500/[0.12] bg-brand-500/[0.14] border dark:border-brand-500/25 border-brand-600/25"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="text-brand-600 dark:text-brand-400">
                  <path fill="currentColor" d="M12 1.5l2.6 6.6 7.1.5-5.5 4.5 1.9 6.9L12 15.9l-6.1 4.1 1.9-6.9-5.5-4.5 7.1-.5z" />
                </svg>
              </div>
              <div>
                <p className="text-[17px] font-bold dark:text-white text-gray-900 leading-tight">
                  {PRO_LIVE ? 'Demist Pro' : "This one's part of Pro"}
                </p>
                {PRO_LIVE && (
                  <p className="text-[12px] dark:text-white/40 text-gray-500 mt-0.5">
                    {/* Someone already on a trial or a comped month is not
                        deciding whether to try Pro, they are deciding whether
                        to keep it, and should be told when it ends. */}
                    {(source_ === 'trial' || source_ === 'comped') && daysLeft !== null
                      ? `Your Pro ends in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}. Keep it for your whole term.`
                      : 'Your whole term, not just last week'}
                  </p>
                )}
              </div>
            </div>
            <button onClick={() => dismiss('close_button')} aria-label="Close" className="text-gray-400 hover:dark:text-white/60 hover:text-gray-700 text-[20px] leading-none shrink-0 p-1 -m-1 transition-colors">×</button>
          </div>

          {!PRO_LIVE && (
            <p className="text-[13px] dark:text-white/60 text-gray-600 leading-relaxed">
              Pro isn&apos;t live yet. Everything you already use stays free. Join the list and you&apos;ll get Pro free for a month when it launches.
            </p>
          )}

          <ul className="space-y-2">
            {proPoints().map(p => (
              <li key={p} className="text-[13px] dark:text-white/70 text-gray-700 flex items-center gap-2.5">
                <span className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 dark:bg-brand-500/20 bg-brand-500/20 text-brand-600 dark:text-brand-400">
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                </span>
                {p}
              </li>
            ))}
          </ul>

          {PRO_LIVE && !clientSecret && askingEmail && (
            <div className="space-y-3">
              <p className="text-[14px] font-semibold dark:text-white text-gray-900">Add your email first</p>
              <p className="text-[13px] dark:text-white/60 text-gray-600 leading-relaxed">
                You are using Demist without an account. Adding an email keeps your Pro, and
                everything you have saved, if you reinstall Demist or use another computer.
              </p>
              <AddEmailForm via="paywall" onLinked={() => { setIsGuest(false); setAskingEmail(false); void startCheckout() }} />
              <button onClick={() => setAskingEmail(false)} className="text-[12px] dark:text-white/40 text-gray-500 underline underline-offset-2">Back</button>
            </div>
          )}

          {PRO_LIVE && !clientSecret && !askingEmail && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {(['year', 'month'] as const).map(i => {
                  const active = checkoutInterval === i
                  const price = i === 'year' ? yearText : monthText
                  return (
                    <button
                      key={i}
                      onClick={() => { choseRef.current = true; setCheckoutInterval(i) }}
                      className={`relative rounded-2xl p-3 text-left border transition-colors ${
                        active
                          ? 'bg-brand-600/[0.1] border-brand-600/40'
                          : 'dark:bg-white/[0.03] bg-black/[0.02] dark:border-white/[0.08] border-black/[0.08] hover:dark:bg-white/[0.05] hover:bg-black/[0.04]'
                      }`}
                    >
                      {i === 'month' && firstMonthText && (
                        <span className="absolute -top-2 right-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-600 text-white">{FIRST_MONTH_PERCENT}% off</span>
                      )}
                      {i === 'year' && (offerText || savingsPct || proOffer?.kind === 'bonus_month') && (
                        <span className="absolute -top-2 right-2 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-brand-600 text-white">
                          {offerText ? 'First-week offer' : proOffer?.kind === 'bonus_month' ? '1 month free' : `Save ${savingsPct}%`}
                        </span>
                      )}
                      <p className={`text-[12px] font-medium ${active ? 'text-brand-700 dark:text-brand-400' : 'dark:text-white/60 text-gray-600'}`}>
                        {i === 'year' ? (studentPrice ? 'Student price' : 'Annual') : 'Monthly'}
                      </p>
                      <p className="text-[17px] font-bold dark:text-white text-gray-900 mt-0.5 tabular-nums">
                        {i === 'year' && offerText && <span className="text-[13px] font-medium dark:text-white/40 text-gray-400 line-through mr-1.5">{price}</span>}
                        {(i === 'year' && offerText) || price || '···'}<span className="text-[12px] font-medium dark:text-white/40 text-gray-500">/{i === 'year' ? 'yr' : 'mo'}</span>
                      </p>
                    </button>
                  )
                })}
              </div>
              {offerText && firstWeekEnd && (
                <p className="text-[12px] dark:text-white/60 text-gray-600 text-center leading-relaxed">
                  {offerText} for your first year if you join in your first week, then {yearText} a year. The offer {endsText(firstWeekEnd)}.
                </p>
              )}
              {proOffer?.kind === 'bonus_month' && (
                <p className="text-[12px] dark:text-white/60 text-gray-600 text-center leading-relaxed">{offerCopy(proOffer).body}</p>
              )}
              {firstMonthText && proOffer && (
                <p className="text-[12px] dark:text-white/60 text-gray-600 text-center leading-relaxed">
                  Monthly: {firstMonthText} for your first month, then {monthText} a month. This offer {endsText(proOffer.ends)}.
                </p>
              )}
              <button
                onClick={onContinue}
                disabled={checkoutLoading}
                className="w-full py-3.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150 disabled:opacity-50"
              >
                {checkoutLoading ? 'Loading checkout…' : `Continue${selectedPriceText ? ` · ${selectedPriceText}${checkoutInterval === 'year' ? '/year' : firstMonthText ? ' for the first month' : '/month'}` : ''}`}
              </button>
              {checkoutError && (
                <p className="text-[12px] text-red-600 dark:text-red-400 text-center">Couldn&apos;t start checkout. Try again in a moment.</p>
              )}
              <p className="text-[11px] dark:text-white/30 text-gray-400 text-center">Cancel anytime. Payments handled securely by Stripe.</p>
            </div>
          )}

          {!PRO_LIVE && (
            state === 'done' || state === 'already' ? (
              <p className="text-[13px] dark:text-white/70 text-gray-700 py-2">
                {state === 'done'
                  ? 'Check your inbox and confirm your email to save your place.'
                  : 'You’re already on the list ✓'}
              </p>
            ) : (
              <div className="flex gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@university.ac.uk"
                  className="flex-1 rounded-xl px-3 py-2.5 text-[13px] bg-black/[0.04] dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.08] outline-none dark:text-white text-gray-900 placeholder:text-gray-400 placeholder:dark:text-white/30"
                />
                <button
                  onClick={join}
                  disabled={state === 'saving' || !email.trim()}
                  className="shrink-0 px-4 py-2.5 rounded-xl bg-brand-600 text-white text-[13px] font-semibold active:scale-[0.97] transition-transform disabled:opacity-40"
                >
                  {state === 'saving' ? '…' : 'Join waitlist'}
                </button>
              </div>
            )
          )}
        </div>

        {/* Embedded Checkout: an iframe on THIS page, not a redirect to
            checkout.stripe.com. Matters most in the desktop app, where any
            top-level navigation off-origin gets kicked out to the OS
            browser (main.js's will-navigate handler) - a redirect there
            looked like checkout abandoning the app entirely. */}
        {PRO_LIVE && clientSecret && stripePromise && !stripeBlocked && (
          <div className="dark:bg-white bg-white" style={{ minHeight: 420 }}>
            <EmbeddedCheckoutProvider
              stripe={stripePromise}
              options={{ clientSecret, onComplete: handleComplete }}
            >
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          </div>
        )}

        {PRO_LIVE && stripeBlocked && (
          <div className="px-5 py-6 text-center space-y-2">
            <p className="text-[14px] font-semibold dark:text-white text-gray-900">The payment form could not load</p>
            <p className="text-[13px] dark:text-white/60 text-gray-600 leading-relaxed">
              This is almost always an ad blocker or privacy extension: several common
              blocklists block Stripe, which we use to take payment. Pause it for this
              page and reopen, or open demist.app in another browser.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
