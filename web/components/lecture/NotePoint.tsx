'use client'

// One point of the notes, with a quiet "More" beside it for what can be done
// with it. Without anything to offer it is the plain line it always was.
import { useId, useState } from 'react'
import { capture } from '@/lib/analytics'
import type { NoteSource } from '@/lib/noteSource'
import { PointExtras } from '@/components/lecture/NoteExtras'

const line = 'text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/75 text-gray-800'
const lastWords = (s: string, n = 220) => (s.length <= n ? s : `… ${s.slice(-n).replace(/^\S*\s/, '')}`)
const firstWords = (s: string, n = 220) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s\S*$/, '')} …`)

export function NotePoint({ sessionId, point, source, extras }: {
  sessionId: string
  point: string
  /** Looks the point up in the transcript. null: not on offer for this one. */
  source: (() => NoteSource | null) | null
  extras: boolean
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<NoteSource | null>(null)
  if (!source && !extras) return <li className={line}>{point}</li>

  const flip = () => {
    if (!open && source) { const f = source(); setFound(f); capture('note_source_opened', { found: !!f }) }
    setOpen(!open)
  }
  return (
    <li className={line}>
      <div className="flex items-start gap-2">
        <span className="flex-1 min-w-0">{point}</span>
        {/* Taller than it looks: 40px to touch, without pushing the lines apart. */}
        <button type="button" onClick={flip} aria-expanded={open} aria-controls={id} aria-label={`${open ? 'Less' : 'More'} about: ${point.slice(0, 80)}`} className="shrink-0 -my-2 min-h-10 px-2 text-[12px] font-medium dark:text-white/60 text-gray-600 dark:hover:text-brand-300 hover:text-brand-700 transition-colors print:hidden">{open ? 'Less' : 'More'}</button>
      </div>
      <div id={id} hidden={!open} className="mt-1.5 mb-3 border-l-2 dark:border-brand-400/40 border-brand-300 pl-3">
        {open && source && (found ? (
          <>
            <p className="text-[12px] font-semibold dark:text-brand-300 text-brand-700 mb-1">Where this was said</p>
            <blockquote dir="auto">
              {found.before && <span className="dark:text-white/60 text-gray-600">{lastWords(found.before)} </span>}
              <span className="font-medium dark:text-white/95 text-gray-900">{found.said}</span>
              {found.after && <span className="dark:text-white/60 text-gray-600"> {firstWords(found.after)}</span>}
            </blockquote>
            <p className="text-[12px] text-gray-500 mt-1">From your transcript, found by matching words. It may not be the exact moment.</p>
          </>
        ) : <p className="text-[13px] dark:text-white/70 text-gray-700">There is no one place in the transcript that clearly matches this. Try the transcript itself.</p>)}
        {open && extras && <PointExtras sessionId={sessionId} point={point} />}
      </div>
    </li>
  )
}
