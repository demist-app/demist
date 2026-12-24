'use client'

// Questions and cards made from a lecture's notes, saved once made. Each shows
// the note it came from after it is answered. How the student did is kept in
// study_items.stats { seen, right, last }, which "Look at again" also reads
// (lib/weakSpots.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture, reportWriteFailure } from '@/lib/analytics'
import { markTold, shuffled, studyTool, type CardBody, type Item, type QuestionBody, type Trouble } from '@/lib/studyTools'
import { useStudyTool } from '@/lib/useStudyTool'
import { card, label, link, primary, Problem, quiet, Waiting } from '@/components/GroupUi'
import { Making, small, TroubleNote, useTold } from '@/components/lecture/StudyBits'

type Q = Item<QuestionBody> & { kind: 'question' }
type C = Item<CardBody> & { kind: 'card' }
type Any = Q | C
type Mode = 'question' | 'card'
const big = 'text-[calc(1.0625rem*var(--df-scale))] font-semibold leading-snug'
const readItems = (sessionId: string) => createClient().from('study_items').select('id, kind, body, stats, created_at').eq('session_id', sessionId).in('kind', ['question', 'card']).order('created_at', { ascending: false }).limit(400)

export function LectureQuiz({ sessionId }: { sessionId: string; title: string; transcript: string }) {
  const on = useStudyTool('note_quiz')
  const [items, setItems] = useState<Any[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [mode, setMode] = useState<Mode>('question')
  // n makes going over the same questions again a new round.
  const [round, setRound] = useState<{ n: number; items: Any[] } | null>(null)
  const [unsaved, setUnsaved] = useState(false)
  const [told, setTold] = useTold()

  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await readItems(sessionId)
    if (error) setFailed(true); else setItems((data ?? []) as unknown as Any[])
  }, [sessionId])
  useEffect(() => { if (on) void load() }, [on, load])

  if (!on) return null
  if (failed) return <Problem retry={() => void load()}>Your quiz could not be loaded.</Problem>
  if (!items) return <div className="mt-6"><Waiting /></div>

  const make = async (fresh: boolean) => {
    if (busy) return
    setBusy(true); setTrouble(null); markTold(); setTold()
    const r = await studyTool<{ items: Any[] }>('quiz', { session_id: sessionId, fresh })
    setBusy(false)
    if (!r.ok) { setTrouble(r.trouble); return }
    capture('note_quiz_made', { again: fresh, questions: r.items.filter(i => i.kind === 'question').length })
    setItems(r.items)
  }
  const answered = async (item: Any, right: boolean) => {
    // The round holds the item as it was when the round began.
    const was = items.find(i => i.id === item.id)?.stats ?? {}
    const stats = { seen: (was.seen ?? 0) + 1, right: (was.right ?? 0) + (right ? 1 : 0), last: right ? 'right' as const : 'wrong' as const }
    setItems(list => (list ?? []).map(i => (i.id === item.id ? { ...i, stats } as Any : i)))
    const { error } = await createClient().from('study_items').update({ stats }).eq('id', item.id)
    if (reportWriteFailure('study.quiz_stats', error)) setUnsaved(true)
  }

  if (!items.length) {
    return (
      <div className={`${card} px-6 py-7 mt-5`}>
        <h2 className="text-[17px] font-semibold mb-1.5">Check what you remember</h2>
        <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700 mb-4">
          About 8 questions and 10 cards from this lecture&rsquo;s notes. Nobody sees how you do but you.{told ? '' : ' Your notes are sent to our server to make them.'}
        </p>
        <button type="button" onClick={() => void make(false)} disabled={busy} className={primary}>{busy ? 'Making them…' : 'Make a quiz'}</button>
        <Making text={busy ? 'Reading your notes. This takes about 20 seconds.' : ''} />
        <TroubleNote trouble={trouble} source="study_quiz" retry={() => void make(false)} />
      </div>
    )
  }

  if (round) return <Round key={round.n} items={round.items} unsaved={unsaved} onAnswer={answered} onAgain={again => setRound({ n: round.n + 1, items: again })} onDone={() => setRound(null)} />

  const kind = items.filter(i => i.kind === mode)
  const latest = kind.filter(i => i.body.set === kind[0].body.set).reverse()
  // From every set, not only the newest one.
  const missed = kind.filter(i => i.stats?.last === 'wrong')
  const begin = (list: Any[], what: string) => { capture('note_quiz_started', { mode, what, count: list.length }); setUnsaved(false); setRound({ n: 0, items: list }) }
  const noun = mode === 'question' ? 'question' : 'card'

  return (
    <div className="mt-5">
      <div className="flex gap-2" role="group" aria-label="How to practise">
        {([['question', 'Questions'], ['card', 'Cards']] as const).map(([m, name]) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`${quiet} ${mode === m ? 'dark:bg-white/[0.1] bg-brand-50 dark:border-brand-400/50 border-brand-400' : ''}`}>{name}</button>
        ))}
      </div>
      <div className={`${card} px-6 py-7 mt-3`}>
        {latest.length ? (
          <>
            <h2 className="text-[17px] font-semibold mb-1.5">{latest.length} {noun}{latest.length === 1 ? '' : 's'} from your notes</h2>
            <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700 mb-4">
              {mode === 'question' ? 'One at a time, with the note each one came from.' : 'Try to say the answer before you look.'} Stop whenever you like.
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => begin(latest, 'all')} className={primary}>Start</button>
              {missed.length > 0 && <button type="button" onClick={() => begin(missed, 'missed')} className={quiet}>Go over {missed.length === 1 ? 'the one' : `the ${missed.length}`} you were not sure of</button>}
            </div>
          </>
        ) : <p className="text-[15px] leading-relaxed">There are no {noun}s for this lecture yet.</p>}
      </div>
      <div className="mt-3">
        <button type="button" onClick={() => void make(true)} disabled={busy} className={`${link} min-h-10 disabled:opacity-50`}>{busy ? 'Making new ones…' : 'Make new questions'}</button>
        <Making text={busy ? 'Reading your notes. This takes about 20 seconds.' : ''} />
        <TroubleNote trouble={trouble} source="study_quiz" retry={() => void make(true)} />
        <p className={`${small} mt-2`}>Made automatically from your notes, so a question can be wrong. Trust your lecture over the quiz.</p>
      </div>
    </div>
  )
}

function Round({ items, unsaved, onAnswer, onAgain, onDone }: { items: Any[]; unsaved: boolean; onAnswer: (i: Any, right: boolean) => void; onAgain: (i: Any[]) => void; onDone: () => void }) {
  const [n, setN] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)   // cards: 'shown'
  const [wrong, setWrong] = useState<Any[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const item = items[n] as Any | undefined
  // Shuffled each time a question comes up, and still while it is on screen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const options = useMemo(() => (item?.kind === 'question' ? shuffled([item.body.right, ...item.body.wrong]) : []), [item?.id])
  useEffect(() => { heading.current?.focus() }, [n])
  useEffect(() => { if (picked) next.current?.focus() }, [picked])

  if (!item) {
    const right = items.length - wrong.length, cards = items[0].kind === 'card'
    return (
      <div className={`${card} px-6 py-8 mt-5`}>
        <h2 ref={heading} tabIndex={-1} className="text-[20px] font-bold mb-1.5 focus:outline-none">That is all of them</h2>
        <p className="text-[15px] leading-relaxed dark:text-white/80 text-gray-700 mb-5">
          {cards ? `You knew ${right} of ${items.length}.` : `${right} of ${items.length} right.`}{' '}
          {wrong.length ? 'The others are worth one more look, now or another day.' : 'You remembered this lecture well.'}
        </p>
        <div className="flex flex-wrap gap-3">
          {wrong.length > 0 && <button type="button" onClick={() => onAgain(wrong)} className={primary}>Try {wrong.length === 1 ? 'that one' : `those ${wrong.length}`} again</button>}
          <button type="button" onClick={onDone} className={wrong.length ? quiet : primary}>Finish</button>
        </div>
        {unsaved && <p role="alert" className={`${small} mt-4`}>Some of these results could not be saved, so they may come up again.</p>}
      </div>
    )
  }

  const result = (right: boolean) => { onAnswer(item, right); if (!right) setWrong(w => [...w, item]) }
  const forward = () => { setPicked(null); setN(n + 1) }
  const from = (
    <div className="mt-4 border-s-2 dark:border-brand-400/40 border-brand-300 ps-3">
      <p className={`${label} mb-1`}>From your notes</p>
      <p dir="auto" className="text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/75 text-gray-700">{item.body.point}</p>
    </div>
  )
  return (
    <div className={`${card} px-5 sm:px-6 py-6 mt-5`}>
      <div className="flex items-center justify-between gap-3 mb-3">
        <p className={small}>{n + 1} of {items.length}</p>
        <button type="button" onClick={onDone} className={`${link} min-h-10`}>Stop here</button>
      </div>
      <h2 ref={heading} tabIndex={-1} dir="auto" className={`${big} focus:outline-none`}>{item.kind === 'question' ? item.body.question : item.body.front}</h2>
      {item.kind === 'question' ? (
        <>
          <div className="mt-4 space-y-2.5" role="group" aria-label="Answers">
            {options.map(o => {
              const isRight = o === item.body.right, shown = picked && (isRight || o === picked)
              return (
                <button
                  key={o} type="button" dir="auto" disabled={!!picked} onClick={() => { setPicked(o); result(isRight) }}
                  className={`w-full min-h-12 text-start px-4 py-3 rounded-2xl border text-[calc(0.9375rem*var(--df-scale))] leading-snug transition-colors ${shown ? (isRight ? 'dark:border-brand-400 border-brand-600 dark:bg-brand-500/15 bg-brand-50 font-medium' : 'dark:border-white/40 border-gray-500 border-dashed') : `dark:border-white/[0.12] border-black/[0.16] ${picked ? 'opacity-60' : 'dark:hover:bg-white/[0.05] hover:bg-black/[0.03]'}`}`}
                >
                  {o}{shown && <span className="block mt-0.5 text-[13px] font-semibold">{isRight ? (o === picked ? 'Yes, this is right' : 'This is the right answer') : 'Your answer'}</span>}
                </button>
              )
            })}
          </div>
          <div role="status">{picked && <span className="sr-only">{picked === item.body.right ? 'Right.' : `Not this one. The right answer is: ${item.body.right}`}</span>}</div>
          {picked && <>{from}<button ref={next} type="button" onClick={forward} className={`${primary} mt-5`}>{n + 1 < items.length ? 'Next' : 'See how it went'}</button></>}
        </>
      ) : !picked ? <button type="button" onClick={() => setPicked('shown')} className={`${primary} mt-5`}>Show the answer</button> : (
        <>
          <p dir="auto" role="status" className="mt-4 text-[calc(1rem*var(--df-scale))] leading-relaxed">{item.body.back}</p>
          {from}
          <div className="flex flex-wrap gap-3 mt-5">
            <button ref={next} type="button" onClick={() => { result(true); forward() }} className={primary}>I knew it</button>
            <button type="button" onClick={() => { result(false); forward() }} className={quiet}>Not yet</button>
          </div>
        </>
      )}
      {unsaved && <p role="alert" className={`${small} mt-4`}>That result could not be saved. You can carry on.</p>}
    </div>
  )
}
