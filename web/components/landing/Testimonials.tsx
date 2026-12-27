'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Testimonial } from '@/lib/testimonials'

const REDUCED = '(prefers-reduced-motion: reduce)'
const watchReduced = (cb: () => void) => {
  const m = window.matchMedia(REDUCED)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}

// Long enough to read, at an unhurried pace: about three words a second.
const readingTime = (quote: string) => Math.max(6000, 2500 + quote.split(/\s+/).length * 330)

/** Real quotes only (lib/testimonials.ts), one at a time. Nothing at all while
 *  there are none. They stay in English on every page: a translation is not
 *  what was said. Every quote is in the HTML, stacked in one grid cell, so the
 *  box is always as tall as the longest and the page never jumps. */
export function Testimonials({ reviews, compact = false, title = 'What students say.' }: { reviews: Testimonial[]; compact?: boolean; title?: string }) {
  const [at, setAt] = useState(0)
  const [paused, setPaused] = useState(false)
  const [held, setHeld] = useState(false)   // pointer or keyboard is on it
  const reduced = useSyncExternalStore(watchReduced, () => window.matchMedia(REDUCED).matches, () => false)
  const n = reviews.length
  const quote = reviews[at]?.quote

  useEffect(() => {
    if (n < 2 || paused || held || reduced || !quote) return
    const t = setTimeout(() => setAt(i => (i + 1) % n), readingTime(quote))
    return () => clearTimeout(t)
  }, [at, n, paused, held, reduced, quote])

  if (n === 0) return null
  const step = (by: number) => setAt(i => (i + by + n) % n)
  const button = 'w-11 h-11 rounded-full flex items-center justify-center hover:opacity-70 transition-opacity'

  return (
    <section id="students" className={compact ? '' : 'relative z-10 px-5 sm:px-12 py-16 sm:py-20 max-w-6xl mx-auto'}>
      <h2 className={compact ? 'text-[19px] font-semibold mb-4' : 'text-[28px] sm:text-[38px] font-bold tracking-tight leading-tight text-balance text-center mb-10'}>{title}</h2>
      <div
        className={compact ? '' : 'max-w-2xl mx-auto'}
        onPointerEnter={e => { if (e.pointerType === 'mouse') setHeld(true) }}
        onPointerLeave={() => setHeld(false)}
        onFocus={e => { if (e.target.matches(':focus-visible')) setHeld(true) }}
        onBlur={() => setHeld(false)}
      >
        <div className="grid rounded-3xl" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          {reviews.map((t, i) => (
            <figure
              key={t.id} lang="en" aria-hidden={i !== at}
              className={`[grid-area:1/1] flex flex-col justify-center transition-opacity duration-500 ${compact ? 'p-6' : 'p-6 sm:p-10 text-center'} ${i === at ? 'opacity-100' : 'opacity-0 pointer-events-none select-none'}`}
            >
              <blockquote className={`leading-relaxed mb-4 whitespace-pre-line break-words ${compact ? 'text-[15px]' : 'text-[16px] sm:text-[19px]'}`}>&ldquo;{t.quote}&rdquo;</blockquote>
              <figcaption className="text-[14px]" style={{ color: 'var(--fg-muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--fg)' }}>{t.name}</span>{t.detail ? `, ${t.detail}` : ''}
              </figcaption>
            </figure>
          ))}
        </div>
        {n > 1 && (
          <div className="flex items-center justify-center gap-1 mt-3" style={{ color: 'var(--fg-muted)' }}>
            <button type="button" className={button} aria-label="Previous review" onClick={() => step(-1)}><Icon d="M15 18l-6-6 6-6" /></button>
            <span className="text-[13px] tabular-nums min-w-12 text-center">{at + 1} / {n}</span>
            <button type="button" className={button} aria-label="Next review" onClick={() => step(1)}><Icon d="M9 18l6-6-6-6" /></button>
            {!reduced && (
              <button type="button" className={button} aria-label={paused ? 'Play reviews' : 'Pause reviews'} onClick={() => setPaused(p => !p)}>
                <Icon d={paused ? 'M7 5l12 7-12 7z' : 'M9 5v14M15 5v14'} />
              </button>
            )}
          </div>
        )}
        <p lang="en" className={`text-[14px] mt-3 ${compact ? '' : 'text-center'}`} style={{ color: 'var(--fg-muted)' }}>Used Demist? <a href="/review" className="inline-block py-2 underline underline-offset-4">Leave a review</a></p>
      </div>
    </section>
  )
}

const Icon = ({ d }: { d: string }) => (
  <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)
