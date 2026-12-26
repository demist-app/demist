'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { money, priceChangeLine } from '@/lib/priceChange'
import { PRO_PRICE_TEXT } from '@/lib/pricing'
import { LIMITS, NEW_FREE_HISTORY_DAYS } from '@/lib/entitlementRules'
import { FREE_LECTURE_MINUTES, FREE_WEEK_WEB_HOURS } from '@/lib/webTrial'

const ROWS: { what: string; free: string; pro: string }[] = [
  { what: 'Words explained live, glossary, flashcards', free: 'Yes', pro: 'Yes' },
  { what: 'Recording in the Windows and iPhone apps', free: 'No limit', pro: 'No limit' },
  { what: 'Full lecture notes', free: `${LIMITS.free.notesPerMonth} a month`, pro: 'Every lecture' },
  { what: 'Your past lectures', free: `Last ${NEW_FREE_HISTORY_DAYS} days`, pro: 'All kept' },
  { what: 'Recording in the browser', free: `3 recordings, ${FREE_LECTURE_MINUTES} minutes each`, pro: 'No limit' },
  { what: 'Listen back to lectures (Windows)', free: 'No', pro: 'Yes' },
  { what: 'Export flashcards to Anki', free: 'No', pro: 'Yes' },
]

/** Free and Pro side by side, every limit stated. Prices are what Checkout
 *  charges this visitor; the list price in pounds shows until they load. */
export function Pricing({ authed, onStart }: { authed: boolean; onStart: () => void }) {
  const [price, setPrice] = useState<{ month: string; year: string }>({ month: PRO_PRICE_TEXT.monthly, year: PRO_PRICE_TEXT.yearly })
  const [change, setChange] = useState<string | null>(null)
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    createClient().functions.invoke('stripe-prices').then(({ data }) => {
      const month = money(data?.month ?? null), year = money(data?.year ?? null)
      // Both or neither, so the two can never be in different currencies.
      if (month && year) setPrice({ month, year })
      setChange(priceChangeLine(data))
    }).catch(() => {})
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const seen = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { capture('home_pricing_viewed', {}); seen.disconnect() }
    }, { threshold: 0.3 })
    seen.observe(el)
    return () => seen.disconnect()
  }, [])

  return (
    <section id="pricing" ref={ref} className="relative z-10 px-5 sm:px-12 py-16 sm:py-24 max-w-3xl mx-auto scroll-mt-6">
      {/* Old links and /waitlist/confirmed still point here. */}
      <span id="pro-waitlist" aria-hidden />
      <h2 className="text-balance text-[28px] sm:text-[38px] font-bold tracking-tight text-center mb-3 leading-tight">Free to use. Pro for every lecture.</h2>
      <p className="text-[15px] text-center mb-10 max-w-md mx-auto" style={{ color: 'var(--fg-muted)' }}>
        Every new account gets Pro free for 7 days. No card, and nothing to cancel.
      </p>

      <div className="rounded-3xl overflow-hidden" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
        <table className="w-full text-left text-[13px] sm:text-[14px] table-fixed">
          <caption className="sr-only">What is in the free plan and in Demist Pro</caption>
          <thead>
            <tr className="align-top">
              <td className="p-4 sm:p-6 w-[38%]" />
              <th scope="col" className="p-3 sm:p-6 font-normal">
                <span className="block font-semibold text-[15px]">Free</span>
                <span className="block text-[22px] sm:text-[26px] font-bold tracking-tight">£0</span>
              </th>
              <th scope="col" className="p-3 sm:p-6 font-normal" style={{ background: 'var(--accent-soft)' }}>
                <span className="block font-semibold text-[15px]" style={{ color: 'var(--accent)' }}>Pro</span>
                <span className="block text-[22px] sm:text-[26px] font-bold tracking-tight">{price.year}</span>
                <span className="block text-[12px] sm:text-[13px]" style={{ color: 'var(--fg-muted)' }}>a year, or {price.month} a month</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(r => (
              <tr key={r.what} style={{ borderTop: '1px solid var(--border)' }}>
                <th scope="row" className="px-4 sm:px-6 py-3.5 font-medium leading-snug">{r.what}</th>
                <td className="px-3 sm:px-6 py-3.5 leading-snug" style={{ color: 'var(--fg-muted)' }}>{r.free}</td>
                <td className="px-3 sm:px-6 py-3.5 leading-snug font-medium" style={{ background: 'var(--accent-soft)' }}>{r.pro}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {change && (
        <p className="text-[14px] leading-relaxed text-center mt-6 max-w-md mx-auto">
          <strong className="font-semibold">Pro is {change}</strong>{' '}
          <span style={{ color: 'var(--fg-muted)' }}>Join before then and it stays at that price when it renews.</span>
        </p>
      )}

      <div className="text-center mt-8">
        <button
          onClick={() => { capture('home_pricing_clicked', { signed_in: authed }); onStart() }}
          className="px-8 py-4 rounded-2xl text-white font-semibold text-[15px] transition-all duration-200 hover:brightness-110 active:scale-[0.97]"
          style={{ background: 'var(--accent-solid)' }}
        >
          {authed ? 'Open Demist' : 'Try Pro free for 7 days'}
        </button>
        <p className="text-[12px] leading-relaxed mt-4 max-w-md mx-auto" style={{ color: 'var(--fg-faint)' }}>
          After 7 days you move to the free plan unless you choose to pay. Paid plans renew each month or year until you cancel, which you can do from your profile at any time. During the free week, browser recordings are up to {FREE_LECTURE_MINUTES} minutes each, {FREE_WEEK_WEB_HOURS} hours in total.
        </p>
      </div>
    </section>
  )
}
