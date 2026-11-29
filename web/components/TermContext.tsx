'use client'

// Wraps a flashcard term. Hover (desktop) or tap (mobile) reveals the
// sentence the term appeared in, with the term emphasised. Same component, both inputs.
//
// The popup is drawn in a portal at a fixed position (2026-11-29): drawn
// inside the term, any card with overflow hidden clipped it, and long
// definitions were cut off. It also flips above the word near the bottom of
// the window and stays inside the window horizontally.

import { useState, useRef, useCallback, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'

const WIDTH = 300
const GAP = 6

export function TermContext({
  term,
  definition,
  context,
  translation,
  children,
}: {
  term: string
  definition: string
  context?: string | null
  translation?: string | null
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null)
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const popRef = useRef<HTMLSpanElement | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    setOpen(true)
  }, [])
  const hideSoon = useCallback(() => {
    closeTimer.current = setTimeout(() => setOpen(false), 120)
  }, [])

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return
    const place = () => {
      const r = anchorRef.current!.getBoundingClientRect()
      const h = popRef.current?.offsetHeight ?? 160
      const width = Math.min(WIDTH, window.innerWidth - 16)
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
      const above = r.bottom + GAP + h > window.innerHeight - 8 && r.top - GAP - h > 8
      setPos({ left, top: above ? r.top - GAP - h : r.bottom + GAP, above })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place) }
  }, [open])

  const highlighted = context
    ? context.split(new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i'))
        .map((part, i) =>
          part.toLowerCase() === term.toLowerCase()
            ? <mark key={i} className="bg-brand-500/25 dark:text-brand-200 text-brand-800 rounded px-0.5">{part}</mark>
            : <span key={i}>{part}</span>
        )
    : null

  return (
    <span
      ref={anchorRef}
      className="relative inline-block"
      onMouseEnter={show}
      onMouseLeave={hideSoon}
      onClick={() => setOpen(o => !o)}
    >
      <span className="cursor-help underline decoration-dotted decoration-brand-500/50 underline-offset-2">
        {children}
      </span>
      {open && typeof document !== 'undefined' && createPortal(
        <span
          ref={popRef}
          role="tooltip"
          style={{ position: 'fixed', left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: Math.min(WIDTH, typeof window !== 'undefined' ? window.innerWidth - 16 : WIDTH), maxHeight: '60vh' }}
          className="z-[100] overflow-y-auto dark:bg-[#1a1328] bg-[#FFFFFF] border dark:border-white/[0.1] border-black/[0.12] rounded-2xl p-3.5 shadow-xl text-left whitespace-normal break-words"
          onMouseEnter={show}
          onMouseLeave={hideSoon}
        >
          <span className="block text-[13px] font-semibold dark:text-white text-gray-900 mb-1">{term}</span>
          <span className="block text-[12px] dark:text-white/70 text-gray-700 leading-relaxed">{definition}</span>
          {translation && (
            <span className="block text-[12px] dark:text-brand-300 text-brand-700 leading-relaxed mt-1.5">{translation}</span>
          )}
          {highlighted && (
            <span className="block text-[11px] dark:text-white/50 text-gray-500 leading-relaxed mt-2 pt-2 border-t dark:border-white/[0.08] border-black/[0.08] italic">
              {highlighted}
            </span>
          )}
        </span>,
        document.body,
      )}
    </span>
  )
}
