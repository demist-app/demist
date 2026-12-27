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
// 2026-12-27: rebuilt. It was grey lines fading into a white box, in silence.
// Now a lecturer is heard (English only), words appear as they are said, the
// hard one lights up and its explanation lands beside it. Then the notes write
// themselves, and the flashcards turn over. The sound file is the clock.
//
// Written by us and clearly labelled a sample: nothing here is detected live,
// nothing is saved, and it makes no claim beyond what Demist does.

import { useEffect, useRef, useState } from 'react'
import { capture } from '@/lib/analytics'
import { notesEngine } from '@/lib/makeNotes'
import { LEVELS, LINE_END, LINE_START, SPEECH_END, SPEECH_SRC, WORD_AT } from '@/lib/sampleLectureTiming'

type Five<T> = [T, T, T, T, T]
type Three<T> = [T, T, T]
/** Everything on screen, so the pages in other languages can pass their own. */
export interface SampleCopy {
  label: string
  whileTitle: string
  notesTitle: string
  cardsTitle: string
  lines: Five<string>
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
  pause: string
  play: string
  again: string
  close: string
}
const EN: SampleCopy = {
  label: 'Sample lecture',
  whileTitle: 'While the lecturer is talking',
  notesTitle: 'And when it ends',
  cardsTitle: 'Before the exam',
  lines: [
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
  pause: 'Pause',
  play: 'Play',
  again: 'Watch again',
  close: 'Close',
}
// Each explanation comes a moment after its word, as it does in the app.
const CARD_AT: Three<number> = [8.2, 13.4, 20.4]
const CARD_LINE: Three<number> = [1, 2, 3]
const NOTE_AT: Three<number> = [SPEECH_END + 0.5, SPEECH_END + 1.5, SPEECH_END + 2.5]
const REMINDER_AT = SPEECH_END + 3.5
const END_AT = SPEECH_END + 4.5
const BARS = 36
const CARD_STYLE = { background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)' }

/** A line cut into words, each with the moment it is said. Other languages
 *  have no recording, so their words share out the same time by length. */
function timed(line: string, i: number, term: string | undefined, spoken: boolean) {
  const words = line.split(' ')
  // By how each word starts, because Polish, Greek and others change its end.
  const starts = (term ?? '').split(/[ ’']/).filter(w => w.length > 2).map(w => w.toLowerCase().slice(0, 5))
  let at = 0
  return words.map((w, k) => {
    const start = at
    at += w.length + 1
    return {
      w,
      hard: starts.some(x => w.toLowerCase().replace(/^.*[’'](?=.{3})/, '').startsWith(x)),
      at: spoken ? WORD_AT[i][k] : LINE_START[i] + (LINE_END[i] - LINE_START[i]) * (start / line.length),
    }
  })
}

function Icon({ d }: { d: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
}
const PAUSE = 'M8 5v14M16 5v14'
const PLAY = 'M7 4.5v15l12-7.5z'
const AGAIN = 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5'
const SOUND = 'M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13'
const SILENT = 'M11 5 6 9H3v6h3l5 4zM16 9.5l5 5M21 9.5l-5 5'

export function SampleLecture({ source, onClose, onRecord, recordLabel = 'Record a lecture', copy = EN, sound = true }: {
  source: string
  onClose: () => void
  onRecord?: () => void
  recordLabel?: string
  copy?: SampleCopy
  /** False where nobody pressed anything: it must never start talking by itself. */
  sound?: boolean
}) {
  const spoken = copy === EN
  const [t, setT] = useState(0)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(!sound)
  // Which flashcard is showing: null until they are opened.
  const [flash, setFlash] = useState<number | null>(null)
  const [turned, setTurned] = useState(false)
  const clock = useRef(0)
  const audio = useRef<HTMLAudioElement | null>(null)
  const finished = useRef(false)
  const flashRef = useRef<HTMLButtonElement | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const talking = t < SPEECH_END
  const ended = t >= END_AT
  const lastFlash = flash === copy.cards.length - 1

  // Into the dialog when it opens, and back to where they were when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    boxRef.current?.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [])
  // The button just pressed is gone or about to be, so keep the keyboard here.
  useEffect(() => { if (flash !== null) flashRef.current?.focus() }, [flash])

  useEffect(() => { capture('sample_lecture_started', { source }) }, [source])

  // The recording leads while it can be heard. Muted, not allowed by the
  // browser, or stuck on a bad connection: a timer keeps the same time.
  useEffect(() => {
    if (!spoken) return
    const a = new Audio()
    a.preload = 'none'
    a.src = SPEECH_SRC
    audio.current = a
    return () => { a.pause(); audio.current = null }
  }, [spoken])

  useEffect(() => {
    if (paused || ended) return
    const a = audio.current
    let leading = false
    let stuck = 0
    let last = Date.now()
    if (a && !muted && clock.current < SPEECH_END) {
      leading = true
      if (Math.abs(a.currentTime - clock.current) > 0.3) a.currentTime = clock.current
      a.play().catch((e: Error) => { if (e.name !== 'AbortError') { leading = false; setMuted(true) } })
    }
    // A timer rather than animation frames: it must keep time when the window
    // is not on top.
    const id = setInterval(() => {
      const now = Date.now(), passed = (now - last) / 1000
      last = now
      if (a && leading && clock.current < SPEECH_END) {
        if (a.ended) clock.current = SPEECH_END
        else if (a.currentTime > clock.current) { clock.current = a.currentTime; stuck = 0 }
        else if ((stuck += passed) > 4) { leading = false; setMuted(true) }
      } else clock.current += passed
      setT(clock.current)
      if (clock.current >= END_AT && !finished.current) { finished.current = true; capture('sample_lecture_finished', { source }) }
    }, 80)
    return () => { clearInterval(id); a?.pause() }
  }, [paused, ended, muted, source])

  const skip = () => { clock.current = END_AT; setT(END_AT); setPaused(false); capture('sample_lecture_skipped', { source }) }
  const again = () => {
    clock.current = 0; setT(0); setFlash(null); setTurned(false); setPaused(false)
    capture('sample_lecture_replayed', { source })
  }
  const toggleSound = () => {
    setMuted(!muted)
    capture('sample_lecture_sound', { source, on: muted })
  }
  const close = () => { capture('sample_lecture_closed', { source, seconds: Math.round(t) }); onClose() }
  const openCards = () => { clock.current = END_AT; setT(END_AT); setFlash(0); setTurned(false); capture('sample_lecture_flashcards_opened', { source }) }
  const closeRef = useRef(close)
  useEffect(() => { closeRef.current = close })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const now = Math.max(0, LINE_START.filter(s => s <= t).length - 1)
  const shown = copy.cards.filter((_, i) => CARD_AT[i] <= t).length
  const tick = Math.floor(t * 10)
  const round = 'w-10 h-10 shrink-0 rounded-full flex items-center justify-center hover:opacity-70 transition-opacity'
  const title = flash !== null ? copy.cardsTitle : talking ? copy.whileTitle : copy.notesTitle

  return (
    <div className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center sm:px-4 bg-black/40" style={{ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }} role="dialog" aria-modal="true" aria-label={copy.label} onClick={e => { if (e.target === e.currentTarget) close() }}>
      <div ref={boxRef} tabIndex={-1} className="outline-none w-full max-w-[940px] rounded-t-[24px] sm:rounded-[24px] shadow-2xl max-h-[97dvh] overflow-y-auto" style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-between gap-3 px-5 sm:px-8 pt-5 sm:pt-6 pb-4">
          <div>
            <p className="flex items-center gap-2 text-[12px] mb-0.5" style={{ color: 'var(--fg-muted)' }}>
              {talking && <span className={`w-2 h-2 rounded-full bg-red-500 ${paused ? '' : 'animate-pulse'}`} aria-hidden />}{copy.label}
            </p>
            <p className="text-[19px] sm:text-[22px] font-bold tracking-tight">{title}</p>
          </div>
          <button onClick={close} aria-label={copy.close} className={`${round} text-[24px] leading-none`} style={{ color: 'var(--fg-muted)' }}>×</button>
        </div>

        <div className="px-5 sm:px-8 h-[min(500px,64dvh)] sm:h-[min(400px,58dvh)]">
          {talking ? (
            <div className="h-full flex flex-col sm:grid sm:grid-cols-[1.25fr_1fr] gap-4 sm:gap-8">
              {/* The lecturer. */}
              <div className="flex-1 min-h-0 flex flex-col">
                <p className="sr-only" aria-live="polite">{copy.lines[now]}</p>
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col justify-end gap-3 sm:gap-4" aria-hidden style={{ maskImage: 'linear-gradient(transparent, #000 28%)', WebkitMaskImage: 'linear-gradient(transparent, #000 28%)' }}>
                  {copy.lines.slice(0, now + 1).map((line, i) => (
                    <p key={line} className={`leading-snug transition-[font-size,opacity] duration-300 ${i === now ? 'text-[23px] sm:text-[31px] font-semibold tracking-tight' : 'text-[15px] sm:text-[16px] opacity-60'}`}>
                      {timed(line, i, copy.cards[CARD_LINE.indexOf(i)]?.[0], spoken).map(({ w, at, hard }, k, all) => (
                        <span key={k}>
                          <span className="transition-[opacity,color,background-color] duration-150 rounded-[4px]" style={{ opacity: at <= t ? 1 : 0, ...(hard && { color: 'var(--accent)', background: 'var(--accent-soft)' }) }}>{w}{hard && all[k + 1]?.hard ? ' ' : ''}</span>{hard && all[k + 1]?.hard ? '' : ' '}
                        </span>
                      ))}
                    </p>
                  ))}
                </div>
                <div className="flex items-center gap-[3px] h-9 sm:h-12 mt-4 shrink-0" aria-hidden>
                  {Array.from({ length: BARS }, (_, i) => {
                    const level = Number(LEVELS[tick - BARS + 1 + i] ?? 0)
                    return <span key={i} className="flex-1 rounded-full transition-[height] duration-100" style={{ height: `${10 + level * 10}%`, background: 'var(--accent-solid)', opacity: 0.25 + (i / BARS) * 0.65 }} />
                  })}
                </div>
              </div>
              {/* Demist. On a phone there is room for the newest one only. */}
              <div className="shrink-0 h-[124px] sm:h-auto flex flex-col sm:justify-end gap-3">
                {copy.cards.map(([term, def], i) => i < shown ? (
                  <div key={term} className={`rounded-2xl p-4 gap-3 animate-explained ${i === shown - 1 ? 'flex' : 'hidden sm:flex'}`} style={CARD_STYLE}>
                    <span className="w-[3px] rounded-full shrink-0" style={{ background: 'var(--accent-solid)' }} />
                    <span>
                      <span className="block text-[15px] sm:text-[16px] font-semibold mb-0.5">{term}</span>
                      <span className="block text-[13px] sm:text-[14px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{def}</span>
                    </span>
                  </div>
                ) : (
                  <div key={term} aria-hidden className={`rounded-2xl h-[100px] ${i === shown ? i === 0 ? '' : 'hidden sm:block' : 'hidden'}`} style={{ border: '1.5px dashed var(--border)' }} />
                ))}
              </div>
            </div>
          ) : flash !== null ? (
            <div className="h-full max-w-[460px] mx-auto flex flex-col justify-center">
              <button
                ref={flashRef}
                onClick={() => setTurned(v => !v)}
                className="relative w-full h-[230px] sm:h-[250px] rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-4"
                style={{ perspective: 1200 }}
              >
                <span className="sr-only" aria-live="polite">{turned ? copy.cards[flash][1] : `${copy.cards[flash][0]}. ${copy.turnOver}`}</span>
                {/* A new card starts face up, without turning back over first. */}
                <span key={flash} aria-hidden className="absolute inset-0 block transition-transform duration-500" style={{ transformStyle: 'preserve-3d', transform: turned ? 'rotateY(180deg)' : 'none' }}>
                  <span className="absolute inset-0 rounded-3xl px-6 flex flex-col items-center justify-center text-center" style={{ ...CARD_STYLE, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}>
                    <span className="block text-[24px] sm:text-[27px] font-bold tracking-tight leading-tight">{copy.cards[flash][0]}</span>
                    <span className="block text-[13px] mt-3" style={{ color: 'var(--fg-muted)' }}>{copy.turnOver}</span>
                  </span>
                  <span className="absolute inset-0 rounded-3xl px-6 flex flex-col items-center justify-center text-center" style={{ ...CARD_STYLE, background: 'var(--accent-solid)', color: '#fff', transform: 'rotateY(180deg)', backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}>
                    <span className="block text-[14px] font-semibold mb-2 opacity-80">{copy.cards[flash][0]}</span>
                    <span className="block text-[17px] sm:text-[19px] leading-snug">{copy.cards[flash][1]}</span>
                  </span>
                </span>
              </button>
              <p className="text-center text-[13px] mt-4 tabular-nums" style={{ color: 'var(--fg-muted)' }}>{flash + 1} / {copy.cards.length}</p>
            </div>
          ) : (
            <div className="h-full overflow-y-auto flex flex-col sm:grid sm:grid-cols-[1.25fr_1fr] gap-4 sm:gap-6 sm:items-center">
              <div className="rounded-3xl p-5 sm:p-7 animate-explained" style={CARD_STYLE}>
                {notesEngine() && <p className="text-[17px] sm:text-[20px] font-bold tracking-tight mb-3">{copy.notesHeading}</p>}
                <ul className="space-y-2.5">
                  {copy.cards.map(([term, def], i) => (
                    <li key={term} className="flex gap-3 text-[14px] sm:text-[15px] leading-relaxed transition-[opacity,transform] duration-500" style={{ opacity: NOTE_AT[i] <= t ? 1 : 0, transform: NOTE_AT[i] <= t ? 'none' : 'translateY(8px)' }}>
                      <span className="w-1.5 h-1.5 mt-[9px] rounded-full shrink-0" style={{ background: 'var(--accent-solid)' }} aria-hidden />
                      {notesEngine() ? <span>{copy.notes[i]}</span> : <span><span className="font-semibold">{term}</span>: {def}</span>}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-4 transition-opacity duration-500" style={{ opacity: REMINDER_AT <= t ? 1 : 0 }}>
                {notesEngine() && (
                  <div className="rounded-3xl p-5" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)' }}>
                    <p className="text-[13px] font-semibold mb-1" style={{ color: 'var(--accent)' }}>{copy.reminderHeading}</p>
                    <p className="text-[15px] sm:text-[16px] font-medium leading-snug">{copy.reminder}</p>
                  </div>
                )}
                <p className="text-[13px] leading-relaxed" style={{ color: 'var(--fg-muted)' }}>{copy.explain}</p>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 sm:px-8 pt-5 pb-5 sm:pb-6" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
          <div className="h-1 rounded-full mb-4 overflow-hidden" style={{ background: 'var(--border)' }} aria-hidden>
            <div className="h-full" style={{ width: `${Math.min(100, (t / END_AT) * 100)}%`, background: 'var(--accent-solid)' }} />
          </div>
          <div className="flex items-center gap-2">
            <button onClick={ended ? again : () => setPaused(p => !p)} aria-label={ended ? copy.again : paused ? copy.play : copy.pause} title={ended ? copy.again : paused ? copy.play : copy.pause} className={round} style={CARD_STYLE}>
              <Icon d={ended ? AGAIN : paused ? PLAY : PAUSE} />
            </button>
            {spoken && talking && (
              <button onClick={toggleSound} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} title={muted ? 'Turn sound on' : 'Turn sound off'} className={muted ? 'h-10 px-4 rounded-full flex items-center gap-2 text-[13px] font-semibold hover:opacity-70 transition-opacity' : round} style={CARD_STYLE}>
                <Icon d={muted ? SILENT : SOUND} />{muted && 'Sound on'}
              </button>
            )}
            <span className="flex-1" />
            {!ended ? (
              <button onClick={skip} className="px-4 py-3 text-[14px] font-medium hover:opacity-70 transition-opacity" style={{ color: 'var(--fg-muted)' }}>{copy.skip}</button>
            ) : flash === null ? (
              <button onClick={openCards} className={`px-4 sm:px-6 py-3 rounded-2xl text-[14px] font-semibold active:scale-[0.97] transition-transform`} style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)', color: 'var(--accent)' }}>{copy.tryCards}</button>
            ) : !lastFlash && (
              <button onClick={() => { setFlash(flash + 1); setTurned(false) }} className="px-4 sm:px-6 py-3 rounded-2xl text-[14px] font-semibold active:scale-[0.97] transition-transform" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent-border)', color: 'var(--accent)' }}>{copy.nextCard}</button>
            )}
            {ended && onRecord && (
              <button onClick={() => { capture('sample_lecture_record_clicked', { source }); onRecord() }} className="px-4 sm:px-6 py-3 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150">
                {recordLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
