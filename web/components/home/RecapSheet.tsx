'use client'

// Two minutes before a class: what each part of the last lecture was about,
// and a few of its words. Read here, on this computer; nothing is made.
import Link from 'next/link'
import { useState } from 'react'
import type { NotesSection } from '@/lib/lectureNotes'
import type { PastLecture } from '@/lib/homeCards'
import { markOpened } from '@/lib/studyPlan'
import { day, label, link, quiet, Sheet } from '@/components/GroupUi'

export function RecapSheet({ lecture, sections, words, href, onClose }: {
  lecture: PastLecture; sections: NotesSection[]; words: { term: string; definition: string }[]; href: string; onClose: () => void
}) {
  const [shown, setShown] = useState<Set<number>>(new Set())
  const flip = (i: number) => setShown(prev => { const n = new Set(prev); if (!n.delete(i)) n.add(i); return n })
  return (
    <Sheet title={`Last time: ${lecture.name || lecture.subject || 'your lecture'}`} onClose={onClose}>
      <p className="text-[13px] dark:text-white/65 text-gray-600 -mt-2 mb-5">{day(lecture.started_at)}</p>
      {sections.length > 0 && (
        <ul className="space-y-4">
          {sections.map((s, i) => (
            <li key={i}>
              {s.heading && <p className="text-[calc(0.9375rem*var(--df-scale))] font-semibold break-words">{s.heading}</p>}
              <p className="text-[calc(0.9375rem*var(--df-scale))] leading-relaxed dark:text-white/80 text-gray-800 break-words">{s.points[0]}</p>
            </li>
          ))}
        </ul>
      )}
      {words.length > 0 && (
        <div className="mt-6">
          <p className={label}>Do you remember these?</p>
          <ul className="mt-1 divide-y dark:divide-white/[0.06] divide-black/[0.08]">
            {words.map((w, i) => (
              <li key={i}>
                <button onClick={() => flip(i)} aria-expanded={shown.has(i)} className="w-full text-left py-3 flex items-baseline justify-between gap-3">
                  <span className="text-[calc(0.9375rem*var(--df-scale))] font-medium break-words min-w-0">{w.term}</span>
                  <span className="shrink-0 text-[13px] text-brand-700 dark:text-brand-300">{shown.has(i) ? 'Hide' : 'Show'}</span>
                </button>
                {shown.has(i) && <p className="pb-3 text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/75 text-gray-700 break-words">{w.definition}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[12px] dark:text-white/60 text-gray-600 mt-6 mb-4">Taken from your notes, which are made automatically unless you have changed them. Check anything important.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href} onClick={() => markOpened(lecture.id)} className={quiet}>Open the whole lecture</Link>
        <button onClick={onClose} className={`${link} px-3 min-h-10`}>Done</button>
      </div>
    </Sheet>
  )
}
