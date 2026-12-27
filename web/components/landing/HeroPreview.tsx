'use client'

import { useEffect, useState } from 'react'

const SPRING = 'cubic-bezier(0.16, 1, 0.3, 1)'
const BARS = [10, 22, 34, 26, 14, 38, 28, 18, 32, 42, 30, 16, 36, 26, 18, 12, 30, 22, 14, 20]

/** What a lecture looks like in Demist. Starts with the explanation already
 *  showing, so nobody has to wait to see what the product does. */
export function HeroPreview({ onPlay }: { onPlay: () => void }) {
  const [elapsed, setElapsed] = useState(154)
  const [shown, setShown] = useState(true)
  useEffect(() => {
    const clock = setInterval(() => setElapsed(e => e + 1), 1000)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => clearInterval(clock)
    let back: ReturnType<typeof setTimeout>
    const loop = setInterval(() => {
      setShown(false)
      back = setTimeout(() => setShown(true), 1100)
    }, 6500)
    return () => { clearInterval(clock); clearInterval(loop); clearTimeout(back) }
  }, [])
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`

  return (
    <div className="w-full max-w-[400px] mx-auto text-left">
      <div className="rounded-3xl p-5 sm:p-6 !pb-10" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-md)' }}>
        <div className="flex items-center justify-between mb-4">
          <span className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
            <span className="font-mono text-[12px]" style={{ color: 'var(--fg-faint)' }}>{clock}</span>
          </span>
          <span className="text-[12px]" style={{ color: 'var(--fg-faint)' }}>Microeconomics</span>
        </div>
        <p className="text-[15px] mb-4 leading-relaxed" style={{ color: 'var(--fg-muted)' }}>
          &ldquo;...so the{' '}
          <span className="font-semibold transition-colors duration-300" style={{ color: shown ? 'var(--accent)' : 'inherit' }}>elasticity of demand</span>
          {' '}here tells us what happens when the price goes up...&rdquo;
        </p>
        <div
          className="rounded-2xl p-4 mb-5 flex gap-3"
          style={{
            background: 'var(--surface)', border: '1px solid var(--border)',
            opacity: shown ? 1 : 0, transform: shown ? 'none' : 'translateY(10px)',
            transition: `opacity 0.38s ${SPRING}, transform 0.38s ${SPRING}`,
          }}
        >
          <span className="w-[3px] rounded-full shrink-0" style={{ background: 'var(--accent-solid)' }} />
          <span className="block">
            <span className="block text-[15px] font-semibold mb-1" style={{ color: 'var(--fg)' }}>Elasticity of demand</span>
            <span className="block text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>How much people change what they buy when the price or their income changes.</span>
          </span>
        </div>
        <div className="flex items-end gap-[3px] h-8 px-1" aria-hidden>
          {BARS.map((h, i) => (
            <span
              key={i}
              className="flex-1 rounded-full"
              style={{
                height: `${h * 0.75}px`, transformOrigin: 'bottom',
                background: `rgba(var(--accent-rgb), ${(0.22 + (h / 42) * 0.58).toFixed(2)})`,
                animation: `equalizer ${0.9 + (i % 5) * 0.15}s ease-in-out ${i * 55}ms infinite alternate`,
              }}
            />
          ))}
        </div>
      </div>
      <button
        onClick={onPlay}
        className="relative z-10 -mt-6 mx-auto flex items-center gap-2.5 pl-2 pr-5 h-12 rounded-full text-[14px] font-semibold hover:-translate-y-0.5 active:scale-[0.97] transition-transform"
        style={{ background: 'var(--surface)', color: 'var(--fg)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-md)' }}
      >
        <span className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: 'var(--accent-solid)' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="#fff" aria-hidden><path d="M7 3.5v17l14-8.5z" /></svg>
        </span>
        Hear a sample lecture
      </button>
    </div>
  )
}
