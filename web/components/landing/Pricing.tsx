'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { money, priceChangeLine } from '@/lib/priceChange'
import { PRO_PRICE_TEXT } from '@/lib/pricing'
import { LIMITS, NEW_FREE_HISTORY_DAYS } from '@/lib/entitlementRules'
import { FREE_LECTURE_MINUTES, FREE_WEEK_WEB_HOURS, WEB_TRIAL_RECORDING_LIMIT } from '@/lib/webTrial'
import { useLanding } from '@/components/landing/DeviceStart'

type Row = [what: string, free: string, pro: string]
/** Every word in the table. {name} is filled in below, so no copy can state a
 *  limit or a price that has changed. */
export interface PricingCopy {
  title: string
  intro: string
  caption: string
  free: string
  pro: string
  perYear: string     // {m} the monthly price
  /** words live, app recording, notes {notes}, history {days}, browser {count} {min}, listen back, Anki */
  rows: [Row, Row, Row, Row, Row, Row, Row]
  note?: string       // straight under the table
  change: string      // {a} today's yearly price, {b} the next one
  changeKeep: string
  cta: string
  smallPrint: string  // {min} {hours}
}
const EN: PricingCopy = {
  title: 'Free to use. Pro for every lecture.',
  intro: 'Every new account gets Pro free for 7 days. No card, and nothing to cancel.',
  caption: 'What is in the free plan and in Demist Pro',
  free: 'Free', pro: 'Pro',
  perYear: 'a year, or {m} a month',
  rows: [
    ['Words explained live, glossary, flashcards', 'Yes', 'Yes'],
    ['Recording in the Windows and iPhone apps', 'No limit', 'No limit'],
    ['Full lecture notes', '{notes} a month', 'Every lecture'],
    ['Your past lectures', 'Last {days} days', 'All kept'],
    ['Recording in the browser', '{count} recordings, {min} minutes each', 'No limit'],
    ['Listen back to lectures (Windows)', 'No', 'Yes'],
    ['Export flashcards to Anki', 'No', 'Yes'],
  ],
  change: 'Founders’ price: {a} a year until 31 January, then {b}.',
  changeKeep: 'Join before then and it stays at that price when it renews.',
  cta: 'Try Pro free for 7 days',
  smallPrint: 'After 7 days you move to the free plan unless you choose to pay. Paid plans renew each month or year until you cancel, which you can do from your profile at any time. During the free week, browser recordings are up to {min} minutes each, {hours} hours in total.',
}
const LIMIT_VALUES: Record<string, string | number | null> = {
  notes: LIMITS.free.notesPerMonth, days: NEW_FREE_HISTORY_DAYS, count: WEB_TRIAL_RECORDING_LIMIT,
  min: FREE_LECTURE_MINUTES, hours: FREE_WEEK_WEB_HOURS,
}
const fill = (text: string, more: Record<string, string> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => String(more[k] ?? LIMIT_VALUES[k] ?? ''))

/** Free and Pro side by side, every limit stated. Prices are what Checkout
 *  charges this visitor; the list price in pounds shows until they load. */
export function Pricing({ copy = EN, compact = false }: {
  /** Another language. */
  copy?: PricingCopy
  /** For a narrow page of text: small left-aligned heading, no outer space. */
  compact?: boolean
}) {
  const { authed, label, start, extra } = useLanding()
  const page = extra.page ?? extra.site_language
  const [price, setPrice] = useState<{ month: string; year: string }>({ month: PRO_PRICE_TEXT.monthly, year: PRO_PRICE_TEXT.yearly })
  const [change, setChange] = useState<{ a: string; b: string } | null>(null)
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    createClient().functions.invoke('stripe-prices').then(({ data }) => {
      const month = money(data?.month ?? null), year = money(data?.year ?? null)
      // Both or neither, so the two can never be in different currencies.
      if (month && year) setPrice({ month, year })
      const a = money(data?.year), b = money(data?.next?.year)
      setChange(priceChangeLine(data) && a && b ? { a, b } : null)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const seen = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { capture('home_pricing_viewed', extra); seen.disconnect() }
    }, { threshold: 0.3 })
    seen.observe(el)
    return () => seen.disconnect()
    // The page never changes while this is mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])

  return (
    <section id="pricing" ref={ref} className={compact ? 'scroll-mt-6' : 'relative z-10 px-5 sm:px-12 py-16 sm:py-24 max-w-3xl mx-auto scroll-mt-6'}>
      {/* Old links and /waitlist/confirmed still point here. */}
      <span id="pro-waitlist" aria-hidden />
      <h2 className={compact ? 'text-[19px] font-semibold mb-2' : 'text-balance text-[28px] sm:text-[38px] font-bold tracking-tight text-center mb-3 leading-tight'}>{copy.title}</h2>
      <p className={compact ? 'text-[15px] mb-5' : 'text-[15px] text-center mb-10 max-w-md mx-auto'} style={{ color: 'var(--fg-muted)' }}>{copy.intro}</p>

      <div className="rounded-3xl overflow-hidden" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
        <table className={`w-full text-left text-[13px] sm:text-[14px] table-fixed ${copy === EN ? '' : 'hyphens-auto break-words'}`}>
          <caption className="sr-only">{copy.caption}</caption>
          <thead>
            <tr className="align-top">
              <td className="p-4 sm:p-6 w-[38%]" />
              <th scope="col" className="p-3 sm:p-6 font-normal">
                <span className="block font-semibold text-[15px]">{copy.free}</span>
                <span className="block text-[22px] sm:text-[26px] font-bold tracking-tight">£0</span>
              </th>
              <th scope="col" className="p-3 sm:p-6 font-normal" style={{ background: 'var(--accent-soft)' }}>
                <span className="block font-semibold text-[15px]" style={{ color: 'var(--accent)' }}>{copy.pro}</span>
                <span className="block text-[22px] sm:text-[26px] font-bold tracking-tight">{price.year}</span>
                <span className="block text-[12px] sm:text-[13px]" style={{ color: 'var(--fg-muted)' }}>{fill(copy.perYear, { m: price.month })}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {copy.rows.map(([what, free, pro]) => (
              <tr key={what} style={{ borderTop: '1px solid var(--border)' }}>
                <th scope="row" className="px-4 sm:px-6 py-3.5 font-medium leading-snug">{what}</th>
                <td className="px-3 sm:px-6 py-3.5 leading-snug" style={{ color: 'var(--fg-muted)' }}>{fill(free)}</td>
                <td className="px-3 sm:px-6 py-3.5 leading-snug font-medium" style={{ background: 'var(--accent-soft)' }}>{fill(pro)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {copy.note && <p className="text-[13px] leading-relaxed mt-3 px-2" style={{ color: 'var(--fg-muted)' }}>{copy.note}</p>}

      {change && (
        <p className="text-[14px] leading-relaxed text-center mt-6 max-w-md mx-auto">
          <strong className="font-semibold">{fill(copy.change, change)}</strong>{' '}
          <span style={{ color: 'var(--fg-muted)' }}>{copy.changeKeep}</span>
        </p>
      )}

      <div className="text-center mt-8">
        <button
          onClick={() => { capture('home_pricing_clicked', { signed_in: authed, ...extra }); start('pricing') }}
          className="px-8 py-4 rounded-2xl text-white font-semibold text-[15px] transition-all duration-200 hover:brightness-110 active:scale-[0.97]"
          style={{ background: 'var(--accent-solid)' }}
        >
          {authed ? label : copy.cta}
        </button>
        <p className="text-[12px] leading-relaxed mt-4 max-w-md mx-auto" style={{ color: 'var(--fg-faint)' }}>
          {fill(copy.smallPrint)}
        </p>
      </div>
    </section>
  )
}
