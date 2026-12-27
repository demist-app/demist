'use client'

// "See it work": a 30-second sample lecture, for people who have not recorded
// one yet.
//
// WHY (2026-11-24). 49 of 83 new people made a first recording of under two
// minutes, talking at their laptop to see what would happen. 6 of them saw a
// word explained, and 7 came back another day. People whose first recording
// was a real lecture came back twelve times out of twenty-nine. A test that
// shows nothing looks like an app that does nothing, so this shows what a
// lecture looks like, with no microphone involved.
//
// Written by us and clearly labelled a sample: nothing here is detected live,
// nothing is saved, and it makes no claim beyond what Demist does.

import { useEffect, useRef, useState } from 'react'
import { capture } from '@/lib/analytics'
import { notesEngine } from '@/lib/makeNotes'

type Six<T> = [T, T, T, T, T, T]
type Three<T> = [T, T, T]
/** Everything on screen, so the pages in other languages can pass their own. */
export interface SampleCopy {
  label: string
  whileTitle: string
  notesTitle: string
  cardsTitle: string
  lines: Six<string>
  /** Word, then its explanation. Also the flashcards. */
  cards: Three<[string, string]>
  notesHeading: string
  notes: Three<string>
  reminderHeading: string
  reminder: string
  explain: string
  tryCards: string
  turnOver: string
  nextCard: string
  skip: string
  close: string
}
const EN: SampleCopy = {
  label: 'Sample lecture',
  whileTitle: 'While the lecturer is talking',
  notesTitle: 'And when it ends',
  cardsTitle: 'Before the exam',
  lines: [
    'Okay, so last week we looked at how the older model explains memory.',
    'Today we are moving on to working memory, from Baddeley and Hitch in 1974.',
    'The central executive decides what you pay attention to, but it doesn’t store anything itself.',
    'The phonological loop deals with sound, so it is what you use when you repeat a number in your head.',
    'And if you stop people rehearsing, with articulatory suppression, that advantage disappears.',
    'Right, the essay is due on the 12th of December, and it goes through Turnitin.',
  ],
  cards: [
    ['Central executive', 'The part of working memory that controls attention and decides what to focus on.'],
    ['Phonological loop', 'The part of working memory that briefly holds sounds and words, like an inner voice.'],
    ['Articulatory suppression', 'Saying something over and over so you cannot silently rehearse what you are trying to remember.'],
  ],
  notesHeading: 'Notes: Working memory',
  notes: [
    'Proposed by Baddeley and Hitch in 1974, after the older model of memory.',
    'The central executive decides what you pay attention to. It does not store anything itself.',
    'The phonological loop deals with sound, for example repeating a number in your head.',
  ],
  reminderHeading: 'In the lecturer’s words',
  reminder: 'The essay is due on the 12th of December, and it goes through Turnitin.',
  explain: 'In a real lecture those three words would already be flashcards. Demist finds words in real teaching, so a quick test of everyday talking often shows nothing.',
  tryCards: 'Try the flashcards',
  turnOver: 'Say what it means, then tap to turn it over',
  nextCard: 'Next card',
  skip: 'Skip to the end',
  close: 'Close',
}
// When each one appears, in seconds. Each explanation comes two seconds after
// the line that uses the word.
const LINE_AT: Six<number> = [0.4, 4, 8, 13, 18, 23]
const CARD_AT: Three<number> = [10, 15, 20]
const NOTES_AT = 27
const END_AT = 30

export function SampleLecture({ source, onClose, onRecord, recordLabel = 'Record a lecture', copy = EN }: { source: string; onClose: () => void; onRecord?: () => void; recordLabel?: string; copy?: SampleCopy }) {
  const [t, setT] = useState(0)
  const startRef = useRef(0)
  const listRef = useRef<HTMLDivElement | null>(null)
  const showNotes = t >= NOTES_AT
  // Which flashcard is showing: null until they are opened.
  const [flash, setFlash] = useState<number | null>(null)
  const [turned, setTurned] = useState(false)
  const flashRef = useRef<HTMLButtonElement | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const lastFlash = flash === copy.cards.length - 1

  // Into the dialog when it opens, and back to where they were when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    boxRef.current?.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [])
  // The button just pressed is gone or about to be, so keep the keyboard here.
  useEffect(() => { if (flash !== null) flashRef.current?.focus() }, [flash])

  useEffect(() => {
    capture('sample_lecture_started', { source })
    startRef.current = Date.now()
    // A timer rather than animation frames: it must keep time when the window
    // is not on top, and four updates a second is plenty.
    const id = setInterval(() => {
      const s = (Date.now() - startRef.current) / 1000
      setT(s)
      if (s >= END_AT) { clearInterval(id); capture('sample_lecture_finished', { source }) }
    }, 250)
    return () => clearInterval(id)
  }, [source])

  const lines = copy.lines.filter((_, i) => LINE_AT[i] <= t)
  const cards = copy.cards.filter((_, i) => CARD_AT[i] <= t)
  const card = cards[cards.length - 1]
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }) }, [lines.length])

  const skip = () => { startRef.current = Date.now() - NOTES_AT * 1000; setT(NOTES_AT); capture('sample_lecture_skipped', { source }) }
  const close = () => { capture('sample_lecture_closed', { source, seconds: Math.round(t) }); onClose() }
  const openCards = () => { setFlash(0); setTurned(false); capture('sample_lecture_flashcards_opened', { source }) }
  const closeRef = useRef(close)
  useEffect(() => { closeRef.current = close })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center sm:px-4 bg-black/30" style={{ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }} role="dialog" aria-modal="true" aria-label={copy.label}>
      <div ref={boxRef} tabIndex={-1} className="outline-none w-full max-w-lg dark:bg-[#181121] bg-[#FFFFFF] border dark:border-white/[0.08] border-black/[0.10] rounded-t-[24px] sm:rounded-[24px] shadow-2xl px-5 sm:px-6 py-6 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <p className="text-[10px] font-bold tracking-[0.18em] uppercase dark:text-brand-400/70 text-brand-700/80 mb-1">{copy.label}</p>
            <p className="text-[18px] font-bold dark:text-white text-gray-900">{flash !== null ? copy.cardsTitle : showNotes ? copy.notesTitle : copy.whileTitle}</p>
          </div>
          <button onClick={close} aria-label={copy.close} className="text-gray-500 hover:dark:text-white/60 hover:text-gray-900 text-[22px] leading-none transition-colors shrink-0">×</button>
        </div>
        <div className="h-1 rounded-full dark:bg-white/[0.06] bg-[#ECE8F4] mb-4 overflow-hidden" aria-hidden>
          <div className="h-full bg-brand-600 transition-[width] duration-300" style={{ width: `${Math.min(100, (t / END_AT) * 100)}%` }} />
        </div>

        {!showNotes ? (
          <>
            <div ref={listRef} className="h-44 overflow-y-auto space-y-2 pr-1" aria-live="polite">
              {lines.map((l, i) => (
                <p key={l} className={`text-[calc(0.9375rem*var(--df-scale))] leading-relaxed transition-colors ${i === lines.length - 1 ? 'dark:text-white text-gray-900' : 'dark:text-white/50 text-gray-500'}`}>{l}</p>
              ))}
            </div>
            <div className="min-h-[104px] mt-4">
              {card && (
                <div key={card[0]} className="rounded-2xl border dark:border-brand-500/25 border-brand-200 dark:bg-brand-500/[0.07] bg-brand-50/70 px-4 py-3 animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>
                  <p className="text-[15px] font-semibold dark:text-white text-gray-900">{card[0]}</p>
                  <p className="text-[13px] dark:text-white/70 text-gray-700 leading-relaxed mt-0.5">{card[1]}</p>
                </div>
              )}
            </div>
          </>
        ) : flash !== null ? (
          <div>
            <button
              ref={flashRef}
              onClick={() => setTurned(v => !v)}
              className="w-full min-h-[190px] rounded-2xl border dark:border-brand-500/25 border-brand-200 dark:bg-brand-500/[0.07] bg-brand-50/70 px-5 py-6 flex flex-col items-center justify-center text-center active:scale-[0.99] transition-transform focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <span aria-live="polite" className="block w-full">
                <span key={`${flash}-${turned}`} className="block animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>
                  <span className={`block font-semibold dark:text-white text-gray-900 ${turned ? 'text-[15px] mb-2' : 'text-[20px]'}`}>{copy.cards[flash][0]}</span>
                  <span className="block text-[14px] leading-relaxed dark:text-white/70 text-gray-700">{turned ? copy.cards[flash][1] : ''}</span>
                </span>
              </span>
              {!turned && <span className="block text-[13px] mt-3 dark:text-white/60 text-gray-600">{copy.turnOver}</span>}
            </button>
            <p className="text-center text-[13px] mt-3 tabular-nums dark:text-white/60 text-gray-600">{flash + 1} / {copy.cards.length}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl border dark:border-white/[0.08] border-black/[0.08] dark:bg-white/[0.03] bg-[#F8F6FB] px-4 py-3">
              {!notesEngine() && (
                <ul className="list-disc pl-5 space-y-1 marker:text-brand-500/60">
                  {copy.cards.map(([term, def]) => <li key={term} className="text-[13px] dark:text-white/75 text-gray-800 leading-relaxed"><span className="font-semibold">{term}</span>: {def}</li>)}
                </ul>
              )}
              {notesEngine() && (
                <>
                  <p className="text-[14px] font-semibold dark:text-white/90 text-gray-900 mb-1">{copy.notesHeading}</p>
                  <ul className="list-disc pl-5 space-y-1 marker:text-brand-500/60">
                    {copy.notes.map(p => <li key={p} className="text-[13px] dark:text-white/75 text-gray-800 leading-relaxed">{p}</li>)}
                  </ul>
                  <p className="text-[12px] font-semibold dark:text-brand-300 text-brand-700 mt-3">{copy.reminderHeading}</p>
                  <p className="text-[13px] dark:text-white/75 text-gray-800 leading-relaxed">{copy.reminder}</p>
                </>
              )}
            </div>
            <p className="text-[13px] dark:text-white/60 text-gray-600 leading-relaxed">
              {copy.explain}
            </p>
            <button onClick={openCards} className="w-full py-3 rounded-2xl border dark:border-brand-500/30 border-brand-300 dark:bg-brand-500/[0.10] bg-brand-50 text-[14px] font-semibold dark:text-brand-300 text-brand-700 active:scale-[0.97] transition-transform">
              {copy.tryCards}
            </button>
          </div>
        )}

        <div className="flex gap-2 mt-5">
          {!showNotes ? (
            <button onClick={skip} className="flex-1 py-3 rounded-2xl dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.12] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all">
              {copy.skip}
            </button>
          ) : flash !== null && !lastFlash ? (
            <button onClick={() => { setFlash(flash + 1); setTurned(false) }} className="flex-1 py-3 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150">
              {copy.nextCard}
            </button>
          ) : (
            <>
              <button onClick={close} className="flex-1 py-3 rounded-2xl dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.12] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all">
                {copy.close}
              </button>
              {onRecord && (
                <button onClick={() => { capture('sample_lecture_record_clicked', { source }); onRecord() }} className="flex-[2] px-3 py-3 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150">
                  {recordLabel}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
