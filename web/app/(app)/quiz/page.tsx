'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { useHoldInstallPrompt } from '@/lib/installPromptGate'

interface Term {
  id: string
  term: string
  definition: string
  created_at: string
}

interface MCQuestion {
  type: 'mc'
  termId: string
  term: string
  correctDefinition: string
  options: { text: string; correct: boolean }[]
}

interface ReverseQuestion {
  type: 'reverse'
  termId: string
  term: string
  correctDefinition: string
  options: { text: string; correct: boolean }[]  // options are terms
}

interface SelfQuestion {
  type: 'self'
  termId: string
  term: string
  correctDefinition: string
}

type QuizQuestion = MCQuestion | ReverseQuestion | SelfQuestion | BlitzQuestion

function buildBlitzQuestions(terms: Term[]): BlitzQuestion[] {
  return [...terms].sort(() => Math.random() - 0.5).slice(0, 10).map(t => ({
    type: 'blitz' as const,
    termId: t.id,
    term: t.term,
    definition: t.definition,
  }))
}

interface BlitzQuestion {
  type: 'blitz'
  termId: string
  term: string
  definition: string
}

type Mode = 'mc' | 'mixed'
type Scope = 'all' | 'week' | 'blitz'
type Phase = 'loading' | 'empty' | 'setup' | 'quiz' | 'done'

// Prefer distractors from the same lecture window (close created_at = same recording session)
function getSameSessionDistractors(term: Term, sortedByDate: Term[], want: number): Term[] {
  const pos = sortedByDate.findIndex(t => t.id === term.id)
  const radius = 8
  const nearby = sortedByDate
    .slice(Math.max(0, pos - radius), Math.min(sortedByDate.length, pos + radius + 1))
    .filter(t => t.id !== term.id)

  if (nearby.length >= want) {
    return [...nearby].sort(() => Math.random() - 0.5).slice(0, want)
  }

  const usedIds = new Set(nearby.map(t => t.id))
  usedIds.add(term.id)
  const rest = sortedByDate.filter(t => !usedIds.has(t.id))
  const extras = [...rest].sort(() => Math.random() - 0.5).slice(0, want - nearby.length)
  return [...nearby, ...extras].sort(() => Math.random() - 0.5)
}

function buildQuestions(terms: Term[], count: number, mode: Mode): QuizQuestion[] {
  const sortedByDate = [...terms].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const shuffled = [...terms].sort(() => Math.random() - 0.5).slice(0, count)

  return shuffled.map((term, i) => {
    // mc mode: alternate forward and reverse. mixed: cycle mc → reverse → self
    const qtype: 'mc' | 'reverse' | 'self' =
      mode === 'mixed'
        ? (['mc', 'reverse', 'self'] as const)[i % 3]
        : i % 2 === 0 ? 'mc' : 'reverse'

    if (qtype === 'self') {
      return { type: 'self', termId: term.id, term: term.term, correctDefinition: term.definition }
    }

    const distractors = getSameSessionDistractors(term, sortedByDate, 3)

    if (qtype === 'reverse') {
      const options = [
        { text: term.term, correct: true },
        ...distractors.map(d => ({ text: d.term, correct: false })),
      ].sort(() => Math.random() - 0.5)
      return { type: 'reverse', termId: term.id, term: term.term, correctDefinition: term.definition, options }
    }

    const options = [
      { text: term.definition, correct: true },
      ...distractors.map(d => ({ text: d.definition, correct: false })),
    ].sort(() => Math.random() - 0.5)
    return { type: 'mc', termId: term.id, term: term.term, correctDefinition: term.definition, options }
  })
}

const COUNT_OPTIONS = [5, 10, 15, 20]

export default function QuizPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const fromStudy = searchParams.get('from') === 'study'
  const [phase, setPhase] = useState<Phase>('loading')
  // Keep the corner Windows-app card off the answer buttons mid-quiz.
  useHoldInstallPrompt(phase === 'quiz')
  const [allTerms, setAllTerms] = useState<Term[]>([])
  const [scope, setScope] = useState<Scope>('all')
  const [mode, setMode] = useState<Mode>('mc')
  const [count, setCount] = useState(10)

  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [idx, setIdx] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [correctCount, setCorrectCount] = useState(0)
  const [wrongTerms, setWrongTerms] = useState<Term[]>([])
  const [answered, setAnswered] = useState(false)
  const [inputAnswer, setInputAnswer] = useState('')

  useEffect(() => {
    ;(async () => {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.user) return
      capture('quiz_viewed')

      const { data } = await supabase
        .from('terms')
        .select('id, term, definition, created_at')
        .eq('user_id', session.user.id)
        .eq('known', false)
        .order('created_at', { ascending: false })

      const terms = (data ?? []) as Term[]
      setAllTerms(terms)
      setPhase(terms.length < 4 ? 'empty' : 'setup')
    })()
  }, [])

  const filtered = scope === 'week'
    ? allTerms.filter(t => t.created_at >= new Date(Date.now() - 7 * 86400000).toISOString())
    : allTerms

  const canStart = scope === 'blitz' ? allTerms.length >= 8 : filtered.length >= 4

  function startQuiz(termList?: Term[]) {
    const qs = scope === 'blitz'
      ? buildBlitzQuestions(allTerms)
      : buildQuestions(termList ?? filtered, Math.min(count, (termList ?? filtered).length), mode)
    setQuestions(qs)
    setIdx(0)
    setSelected(null)
    setRevealed(false)
    setCorrectCount(0)
    setWrongTerms([])
    setAnswered(false)
    setInputAnswer('')
    setPhase('quiz')
    capture('quiz_started', { scope, mode: scope === 'blitz' ? 'blitz' : mode, count: qs.length })
  }

  function pickAnswer(text: string) {
    if (answered) return
    const q = questions[idx] as MCQuestion
    const isCorrect = q.options.find(o => o.text === text)?.correct ?? false
    setSelected(text)
    setAnswered(true)
    if (isCorrect) {
      setCorrectCount(c => c + 1)
    } else {
      setWrongTerms(prev => [...prev, { id: q.termId, term: q.term, definition: q.correctDefinition, created_at: '' }])
    }
  }

  function selfGrade(isCorrect: boolean) {
    if (answered) return
    const q = questions[idx] as SelfQuestion
    setAnswered(true)
    if (isCorrect) {
      setCorrectCount(c => c + 1)
    } else {
      setWrongTerms(prev => [...prev, { id: q.termId, term: q.term, definition: q.correctDefinition, created_at: '' }])
    }
  }

  function submitBlitz() {
    const q = questions[idx] as BlitzQuestion
    const isCorrect = inputAnswer.trim().toLowerCase() === q.term.toLowerCase()
    setAnswered(true)
    if (isCorrect) setCorrectCount(c => c + 1)
    else setWrongTerms(prev => [...prev, { id: q.termId, term: q.term, definition: q.definition, created_at: '' }])
  }

  function next() {
    if (idx + 1 >= questions.length) {
      setPhase('done')
      capture('quiz_completed', {
        correct: correctCount,
        total: questions.length,
        pct: Math.round((correctCount / questions.length) * 100),
      })
    } else {
      setIdx(i => i + 1)
      setSelected(null)
      setRevealed(false)
      setAnswered(false)
      setInputAnswer('')
    }
  }

  const pct = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0
  const progress = questions.length > 0 ? (idx / questions.length) * 100 : 0

  // ── Empty ──
  if (phase === 'empty') {
    return (
      <main className="h-dvh sm:h-[calc(100dvh-3.5rem)] dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col items-center justify-center px-6 nav-bottom-pad overflow-hidden">
        <div className="flex flex-col items-center text-center gap-3 max-w-xs">
          <div className="w-14 h-14 rounded-2xl dark:bg-white/[0.04] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.16] flex items-center justify-center mb-1">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="text-gray-600">
              <circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <p className="text-[22px] font-bold">Not enough terms</p>
          <p className="dark:text-white/60 text-gray-700 text-[14px] leading-relaxed">
            You need at least 4 terms in your glossary to start a quiz. Record or import a lecture to get started.
          </p>
          <div className="flex gap-2 mt-2">
            <Link href="/dashboard" className="px-5 py-2.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150">
              Record a lecture
            </Link>
            <Link href="/import" className="px-5 py-2.5 rounded-2xl dark:bg-white/[0.05] bg-[#F8F6FB] border dark:border-white/[0.09] border-black/[0.14] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all">
              Import a file
            </Link>
          </div>
        </div>
      </main>
    )
  }

  // ── Loading ──
  if (phase === 'loading') {
    return (
      <main className="h-dvh sm:h-[calc(100dvh-3.5rem)] dark:bg-[#110B1C] bg-[#F3F0F8] flex flex-col nav-bottom-pad overflow-hidden">
        <div className="flex-1 flex items-center justify-center">
          <div className="w-8 h-8 border-2 dark:border-white/20 border-black/20 border-t-brand-500 rounded-full animate-spin" />
        </div>
      </main>
    )
  }

  // ── Setup ──
  if (phase === 'setup') {
    return (
      <main className="h-dvh sm:h-[calc(100dvh-3.5rem)] dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col overflow-hidden nav-bottom-pad">
        <header className="sm:hidden shrink-0 flex items-center px-4 h-14 border-b dark:border-white/[0.05] border-black/[0.06]">
          {fromStudy ? (
            <button
              onClick={() => router.push('/study')}
              className="flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:dark:text-white hover:text-gray-900 transition-colors -ml-1"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
              Study
            </button>
          ) : (
            <span className="font-semibold tracking-tight text-[15px]">Quiz</span>
          )}
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="w-full max-w-md mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">

            <div className="animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '0ms' }}>
              <p className="text-[22px] font-bold mb-1">Test yourself</p>
              <p className="text-[13px] text-gray-600">{allTerms.length} {allTerms.length === 1 ? 'term' : 'terms'} in your glossary</p>
            </div>

            {/* Scope */}
            <div className="animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '60ms' }}>
              <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-gray-600 mb-2">Which terms</p>
              <div className="grid grid-cols-3 gap-2">
                {([
                  ['all', 'All terms', `${allTerms.length} ${allTerms.length === 1 ? 'term' : 'terms'}`],
                  ['week', 'This week', `${allTerms.filter(t => t.created_at >= new Date(Date.now() - 7 * 86400000).toISOString()).length} terms`],
                  ['blitz', 'Blitz', '10 fill-in-the-blank'],
                ] as const).map(([val, label, desc]) => (
                  <button
                    key={val}
                    onClick={() => setScope(val)}
                    className={`flex flex-col items-start px-3 py-3 rounded-2xl border text-left transition-colors active:scale-[0.97] ${
                      scope === val
                        ? 'dark:bg-brand-500/10 bg-brand-50 border-brand-500/40 dark:text-brand-300 text-brand-800'
                        : 'dark:bg-white/[0.03] bg-[#FFFFFF] dark:border-white/[0.07] border-black/[0.14] dark:text-white text-gray-900'
                    }`}
                  >
                    <span className="text-[13px] font-semibold">{label}</span>
                    <span className={`text-[11px] mt-0.5 leading-snug ${scope === val ? 'dark:text-brand-400/70 text-brand-700/70' : 'text-gray-600'}`}>{desc}</span>
                  </button>
                ))}
              </div>
              {!canStart && scope === 'week' && (
                <p className="text-[12px] text-orange-500 mt-2">Not enough terms from this week. Switch to All terms.</p>
              )}
              {!canStart && scope === 'blitz' && (
                <p className="text-[12px] text-orange-500 mt-2">Blitz needs at least 8 terms. Record more lectures to unlock it.</p>
              )}
            </div>

            {/* Mode: hidden for Blitz */}
            {scope !== 'blitz' && (
              <div className="animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '120ms' }}>
                <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-gray-600 mb-2">Question style</p>
                <div className="grid grid-cols-2 gap-2">
                  {([['mc', 'Term & Definition', 'Forward + reverse MC'], ['mixed', 'Mixed', 'MC + self-recall']] as const).map(([val, label, desc]) => (
                    <button
                      key={val}
                      onClick={() => setMode(val)}
                      className={`flex flex-col items-start px-4 py-3.5 rounded-2xl border text-left transition-colors active:scale-[0.97] ${
                        mode === val
                          ? 'dark:bg-brand-500/10 bg-brand-50 border-brand-500/40 dark:text-brand-300 text-brand-800'
                          : 'dark:bg-white/[0.03] bg-[#FFFFFF] dark:border-white/[0.07] border-black/[0.14] dark:text-white text-gray-900'
                      }`}
                    >
                      <span className="text-[13px] font-semibold">{label}</span>
                      <span className={`text-[11px] mt-0.5 ${mode === val ? 'dark:text-brand-400/70 text-brand-700/70' : 'text-gray-600'}`}>{desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Count: hidden for Blitz */}
            {scope !== 'blitz' && (
              <div className="animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '180ms' }}>
                <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-gray-600 mb-2">Number of questions</p>
                <div className="flex gap-2">
                  {COUNT_OPTIONS.map(n => {
                    const available = Math.min(n, filtered.length)
                    const disabled = filtered.length < 4 || n > filtered.length + 3
                    return (
                      <button
                        key={n}
                        onClick={() => !disabled && setCount(n)}
                        disabled={disabled}
                        className={`flex-1 py-3 rounded-2xl border text-[13px] font-semibold transition-colors active:scale-[0.97] disabled:opacity-30 ${
                          count === n
                            ? 'dark:bg-brand-500/10 bg-brand-50 border-brand-500/40 dark:text-brand-300 text-brand-800'
                            : 'dark:bg-white/[0.03] bg-[#FFFFFF] dark:border-white/[0.07] border-black/[0.14] dark:text-white text-gray-900'
                        }`}
                      >
                        {available < n ? available : n}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '240ms' }}>
              <button
                onClick={() => canStart && startQuiz()}
                disabled={!canStart}
                className="w-full py-3.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[15px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150 disabled:opacity-40"
              >
                {scope === 'blitz' ? 'Start Blitz' : 'Start quiz'}
              </button>
            </div>
          </div>
        </div>
      </main>
    )
  }

  // ── Quiz ──
  if (phase === 'quiz') {
    const q = questions[idx]
    const isOptionQ = q.type === 'mc' || q.type === 'reverse'
    const isSelf = q.type === 'self'
    const isBlitz = q.type === 'blitz'

    // What to show in the big card and how to label the question
    const questionLabel =
      q.type === 'mc'      ? 'What does this mean?' :
      q.type === 'reverse' ? 'Which term matches this definition?' :
      q.type === 'blitz'   ? 'Type the term that matches this definition' :
                             'What is the definition of this term?'

    const cardContent  = q.type === 'reverse' ? q.correctDefinition : q.type === 'blitz' ? q.definition : q.term
    const cardIsLong   = cardContent.length > 60

    return (
      <main className="h-dvh sm:h-[calc(100dvh-3.5rem)] dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col overflow-hidden nav-bottom-pad">
        <header className="sm:hidden shrink-0 flex items-center justify-between pl-4 pr-28 h-14 border-b dark:border-white/[0.05] border-black/[0.06]">
          {fromStudy ? (
            <button
              onClick={() => router.push('/study')}
              className="flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:dark:text-white hover:text-gray-900 transition-colors -ml-1"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
              Study
            </button>
          ) : (
            <span className="font-semibold tracking-tight text-[15px]">Quiz</span>
          )}
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold tracking-[0.14em] uppercase px-2 py-0.5 rounded-full dark:bg-white/[0.06] bg-black/[0.06]" style={{ color: 'var(--fg-muted)' }}>
              {q.type === 'mc' ? 'Term → Def' : q.type === 'reverse' ? 'Def → Term' : q.type === 'blitz' ? 'Blitz' : 'Recall'}
            </span>
            <span className="text-[13px] text-gray-600 tabular-nums">{idx + 1}/{questions.length}</span>
          </div>
        </header>

        <div className="flex-1 min-h-0 w-full max-w-2xl mx-auto flex flex-col px-4 sm:px-6 pt-4 pb-4">
          {/* Progress */}
          <div className="shrink-0 h-1 dark:bg-white/[0.06] bg-[#F1EEF7] rounded-full mb-4 overflow-hidden">
            <div className="h-full bg-brand-500 rounded-full transition-all duration-500" style={{ width: `${progress}%` }} />
          </div>

          {/* Question card */}
          <div className="shrink-0 mb-4">
            <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-gray-600 mb-1.5">{questionLabel}</p>
            <div className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.14] rounded-2xl px-5 py-4">
              <p className={`font-bold leading-snug ${cardIsLong ? 'text-[16px]' : 'text-[22px]'}`}>{cardContent}</p>
            </div>
          </div>

          {/* MC / Reverse options */}
          {isOptionQ && (
            <div className="flex-1 min-h-0 overflow-y-auto">
              <div className="space-y-2.5">
                {(q as MCQuestion | ReverseQuestion).options.map((opt, i) => {
                  const isSelected = selected === opt.text
                  const showResult = answered
                  const correct = opt.correct
                  let cls = 'dark:bg-white/[0.03] bg-[#FFFFFF] dark:border-white/[0.07] border-black/[0.14] dark:text-white text-gray-900'
                  if (showResult && correct) cls = 'bg-emerald-500/10 border-emerald-500/40 dark:text-emerald-300 text-emerald-800'
                  else if (showResult && isSelected && !correct) cls = 'bg-red-500/10 border-red-500/40 dark:text-red-300 text-red-700'
                  return (
                    <button
                      key={i}
                      onClick={() => pickAnswer(opt.text)}
                      disabled={answered}
                      className={`w-full text-left px-4 py-3.5 rounded-2xl border text-[14px] leading-snug transition-colors active:scale-[0.97] disabled:cursor-default ${cls}`}
                    >
                      <span className="font-semibold mr-2 text-gray-500">{String.fromCharCode(65 + i)}.</span>
                      {opt.text}
                    </button>
                  )
                })}
              </div>

              {answered && (
                <button
                  onClick={next}
                  className="w-full mt-4 py-3.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[15px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150 animate-step opacity-0"
                  style={{ animationFillMode: 'forwards' }}
                >
                  {idx + 1 >= questions.length ? 'See results' : 'Next →'}
                </button>
              )}
            </div>
          )}

          {/* Blitz fill-in-the-blank */}
          {isBlitz && (
            <div className="flex-1 min-h-0 flex flex-col gap-3">
              {!answered ? (
                <>
                  <input
                    autoFocus
                    type="text"
                    value={inputAnswer}
                    onChange={e => setInputAnswer(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && inputAnswer.trim()) submitBlitz() }}
                    placeholder="Type the term…"
                    className="w-full px-4 py-3.5 rounded-2xl text-[15px] dark:bg-white/[0.05] bg-[#FFFFFF] border dark:border-white/[0.09] border-black/[0.14] dark:text-white text-gray-900 focus:outline-none focus:border-brand-500/50 transition-colors"
                  />
                  <button
                    onClick={submitBlitz}
                    disabled={!inputAnswer.trim()}
                    className="w-full py-3.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[15px] font-semibold active:scale-[0.97] transition-[filter,transform] disabled:opacity-40 duration-150"
                  >
                    Check →
                  </button>
                </>
              ) : (
                <div className="flex flex-col gap-3 animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>
                  {inputAnswer.trim().toLowerCase() === (q as BlitzQuestion).term.toLowerCase() ? (
                    <div className="px-5 py-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
                      <p className="text-[14px] font-semibold text-emerald-700 dark:text-emerald-400 mb-0.5">Correct!</p>
                      <p className="text-[13px] dark:text-white/70 text-gray-700">{(q as BlitzQuestion).term}</p>
                    </div>
                  ) : (
                    <div className="px-5 py-4 rounded-2xl bg-red-500/10 border border-red-500/30">
                      <p className="text-[13px] text-red-600 dark:text-red-400 mb-1">You wrote: <span className="font-semibold">{inputAnswer}</span></p>
                      <p className="text-[13px] dark:text-white/70 text-gray-700">Answer: <span className="font-semibold dark:text-white text-gray-900">{(q as BlitzQuestion).term}</span></p>
                    </div>
                  )}
                  <button
                    onClick={next}
                    className="w-full py-3.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[15px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150"
                  >
                    {idx + 1 >= questions.length ? 'See results' : 'Next →'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Self-recall */}
          {isSelf && (
            <div className="flex-1 min-h-0 flex flex-col">
              {!revealed ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3">
                  <p className="text-[13px] text-gray-600 text-center">Think about it, then reveal</p>
                  <button
                    onClick={() => setRevealed(true)}
                    className="w-full max-w-sm py-4 rounded-2xl text-[15px] font-semibold dark:bg-white/[0.06] bg-[#F1EEF7] border dark:border-white/[0.08] border-black/[0.13] dark:text-white text-gray-900 active:scale-[0.97] transition-colors duration-150"
                  >
                    Reveal definition
                  </button>
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
                  <div className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.14] rounded-2xl px-5 py-4">
                    <p className="text-[11px] font-bold tracking-[0.18em] uppercase dark:text-brand-400/70 text-brand-700/70 mb-2">Definition</p>
                    <p className="text-[15px] leading-relaxed dark:text-white/90 text-gray-800">{q.correctDefinition}</p>
                  </div>

                  {!answered ? (
                    <div className="grid grid-cols-3 gap-2 animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>
                      <button
                        onClick={() => selfGrade(false)}
                        className="py-3 rounded-2xl border border-red-500/40 dark:text-red-400 text-red-600 text-[13px] font-semibold bg-red-500/5 hover:bg-red-500/10 active:scale-[0.97] transition-colors duration-150 flex flex-col items-center gap-0.5"
                      >
                        <span>Didn't know</span>
                      </button>
                      <button
                        onClick={() => selfGrade(false)}
                        className="py-3 rounded-2xl border dark:border-orange-500/40 border-orange-400/50 dark:text-orange-400 text-orange-600 text-[13px] font-semibold dark:bg-orange-500/5 bg-orange-50 hover:bg-orange-500/10 active:scale-[0.97] transition-colors duration-150 flex flex-col items-center gap-0.5"
                      >
                        <span>Almost</span>
                      </button>
                      <button
                        onClick={() => selfGrade(true)}
                        className="py-3 rounded-2xl border border-emerald-500/40 dark:text-emerald-400 text-emerald-700 text-[13px] font-semibold bg-emerald-500/5 hover:bg-emerald-500/10 active:scale-[0.97] transition-colors duration-150 flex flex-col items-center gap-0.5"
                      >
                        <span>Knew it</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={next}
                      className="py-3.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[15px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150 animate-step opacity-0"
                      style={{ animationFillMode: 'forwards' }}
                    >
                      {idx + 1 >= questions.length ? 'See results' : 'Next →'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    )
  }

  // ── Done ──
  const wrongCount = wrongTerms.length
  const correctFinal = questions.length - wrongCount
  const pctFinal = Math.round((correctFinal / questions.length) * 100)

  return (
    <main className="h-dvh sm:h-[calc(100dvh-3.5rem)] dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col overflow-hidden nav-bottom-pad">
      <header className="sm:hidden shrink-0 flex items-center justify-between px-4 h-14 border-b dark:border-white/[0.05] border-black/[0.06]">
        {fromStudy ? (
          <button
            onClick={() => router.push('/study')}
            className="flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:dark:text-white hover:text-gray-900 transition-colors -ml-1"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Study
          </button>
        ) : (
          <span className="font-semibold tracking-tight text-[15px]">Quiz complete</span>
        )}
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="w-full max-w-md mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">

          {/* Score */}
          <div className="flex flex-col items-center text-center gap-1 animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '0ms' }}>
            <p className="text-[48px] font-bold leading-none dark:text-brand-400 text-brand-600 tabular-nums">{pctFinal}%</p>
            <p className="text-[14px] text-gray-600 mt-1">{correctFinal} of {questions.length} correct</p>
          </div>

          {/* Performance message */}
          <div className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.06] border-black/[0.16] rounded-2xl px-5 py-4 animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '80ms' }}>
            <p className="text-[14px] dark:text-white/80 text-gray-700 leading-relaxed">
              {pctFinal >= 80
                ? '🎯 Strong session. You have a solid grip on this material.'
                : pctFinal >= 50
                  ? '📈 Good progress. A few terms need more practice, see below.'
                  : '💪 Keep going. These will click with a few more reviews.'}
            </p>
          </div>

          {/* Distribution */}
          <div className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.06] border-black/[0.16] rounded-2xl px-5 py-4 animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '160ms' }}>
            <p className="text-[10px] font-bold tracking-[0.18em] text-gray-600 uppercase mb-3">Breakdown</p>
            <div className="space-y-2.5">
              {[
                { label: 'Correct', count: correctFinal, cls: 'bg-emerald-500' },
                { label: 'Wrong', count: wrongCount, cls: 'bg-red-500/60' },
              ].map(({ label, count, cls }) => (
                <div key={label} className="flex items-center gap-3">
                  <span className="text-[11px] text-gray-600 w-14 shrink-0">{label}</span>
                  <div className="flex-1 h-2 dark:bg-white/[0.05] bg-black/[0.06] rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${cls} transition-all duration-700`} style={{ width: `${questions.length > 0 ? (count / questions.length) * 100 : 0}%` }} />
                  </div>
                  <span className="text-[11px] text-gray-600 w-5 text-right tabular-nums shrink-0">{count}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Wrong terms to review */}
          {wrongTerms.length > 0 && (
            <div className="animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '240ms' }}>
              <p className="text-[10px] font-bold tracking-[0.18em] text-gray-600 uppercase mb-2">Review these</p>
              <div className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.06] border-black/[0.16] rounded-2xl overflow-hidden">
                {wrongTerms.map((t, i) => (
                  <div key={t.id} className={`px-4 py-3.5 ${i > 0 ? 'border-t dark:border-white/[0.04] border-black/[0.05]' : ''}`}>
                    <p className="text-[13px] font-semibold dark:text-white/90 text-gray-900">{t.term}</p>
                    <p className="text-[12px] text-gray-600 mt-0.5 leading-relaxed">{t.definition}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* CTAs */}
          <div className="flex flex-col gap-2 animate-step opacity-0" style={{ animationFillMode: 'forwards', animationDelay: '320ms' }}>
            {wrongTerms.length >= 4 && (
              <button
                onClick={() => startQuiz(wrongTerms)}
                className="w-full py-3.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150"
              >
                Retake with wrong terms only
              </button>
            )}
            <button
              onClick={() => setPhase('setup')}
              className="w-full py-3 rounded-2xl dark:bg-white/[0.05] bg-[#F8F6FB] border dark:border-white/[0.09] border-black/[0.14] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all"
            >
              New quiz
            </button>
            <Link
              href="/flashcards"
              className="w-full py-3 text-center rounded-2xl dark:bg-white/[0.05] bg-[#F8F6FB] border dark:border-white/[0.09] border-black/[0.14] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all"
            >
              Back to flashcards
            </Link>
          </div>
        </div>
      </div>
    </main>
  )
}
