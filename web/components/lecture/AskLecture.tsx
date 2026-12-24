'use client'

// Ask your lecture. Every answer comes from this lecture's transcript, with the
// lecturer's own sentences under it, checked by the server to be really there
// (backend/supabase/functions/study-tools).
import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture, reportWriteFailure } from '@/lib/analytics'
import { markTold, MAX_QUESTION, studyTool, type AnswerBody, type Item, type Trouble } from '@/lib/studyTools'
import { useStudyTool } from '@/lib/useStudyTool'
import { card, input, label, link, primary, Problem, quiet, Waiting } from '@/components/GroupUi'
import { body as bodyText, Making, small, TroubleNote, useTold } from '@/components/lecture/StudyBits'

type Answered = Omit<Item<AnswerBody>, 'id'> & { id: string | null }
const IDEAS = ['What were the main points?', 'What did the lecturer say about the exam?', 'Which examples were used, and what did they show?']

const SAID: Record<AnswerBody['status'], string | null> = {
  answered: null, partly: null,
  quotes_only: 'Here is what the lecturer said about it.',
  unsure: 'We could not find the lecturer’s own words to back up an answer, so we are not showing one. Try asking in another way, or look in the transcript.',
  not_covered: 'This lecture does not seem to cover that. If you think it did, try asking with the words the lecturer used.',
  not_ours: 'We can’t write essays or assignments for you. Ask what the lecturer said about the topic instead, and use the answers to write your own.',
}

export function AskLecture({ sessionId }: { sessionId: string; title: string; transcript: string }) {
  const on = useStudyTool('ask')
  const [items, setItems] = useState<Answered[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const [told, setTold] = useTold()
  const box = useRef<HTMLTextAreaElement>(null)

  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await createClient().from('study_items').select('id, body, stats, created_at').eq('session_id', sessionId).eq('kind', 'answer').order('created_at', { ascending: false }).limit(200)
    if (error) setFailed(true); else setItems((data ?? []) as Answered[])
  }, [sessionId])
  useEffect(() => { if (on) void load() }, [on, load])

  if (!on) return null
  if (failed) return <Problem retry={() => void load()}>Your questions could not be loaded.</Problem>
  if (!items) return <div className="mt-6"><Waiting /></div>

  const ask = async () => {
    const q = question.trim()
    if (busy || q.length < 2) return
    setBusy(true); setTrouble(null); setMsg('Reading your lecture. This can take up to half a minute for a long one.')
    markTold(); setTold()
    const r = await studyTool<{ item: Answered; left: number; unsaved?: boolean }>('ask', { session_id: sessionId, question: q })
    setBusy(false)
    if (!r.ok) { setMsg(''); setTrouble(r.trouble); return }
    capture('lecture_asked', { status: r.item.body.status, quotes: r.item.body.quotes.length })
    setItems([r.item, ...items]); setLeft(r.left); setQuestion('')
    setMsg(r.unsaved ? 'Here is your answer, but it could not be saved. Copy it if you want to keep it.' : r.item.body.status === 'not_ours' ? '' : 'Your answer is below.')
  }
  const remove = async (id: string) => {
    const { error } = await createClient().from('study_items').delete().eq('id', id)
    if (reportWriteFailure('study.answer_remove', error)) { setMsg('That could not be removed. Try again.'); return }
    setItems(list => (list ?? []).filter(i => i.id !== id)); setMsg('Removed.')
  }

  return (
    <div className="mt-5">
      <form onSubmit={e => { e.preventDefault(); void ask() }}>
        <label htmlFor="ask-lecture" className="block text-[16px] font-semibold mb-1">Ask about this lecture</label>
        <p id="ask-lecture-help" className={`${small} mb-3`}>
          Answers come only from what was said in this lecture.{told ? '' : ' When you ask, the lecture’s transcript is sent to our server to find the answer.'}
        </p>
        <textarea
          id="ask-lecture" ref={box} rows={2} maxLength={MAX_QUESTION} value={question} dir="auto" aria-describedby="ask-lecture-help"
          onChange={e => setQuestion(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask() } }}
          className={`${input} resize-y`}
        />
        <div className="flex flex-wrap items-center gap-3 mt-3">
          <button type="submit" disabled={busy || question.trim().length < 2} className={primary}>{busy ? 'Reading…' : 'Ask'}</button>
          {left !== null && left <= 3 && <span className={small}>{left === 0 ? 'That was your last question for today.' : `${left} ${left === 1 ? 'question' : 'questions'} left today.`}</span>}
        </div>
      </form>
      {!items.length && !busy && (
        <div className="mt-5">
          <p className={`${small} mb-2`}>Not sure where to start?</p>
          <div className="flex flex-wrap gap-2">
            {IDEAS.map(i => <button key={i} type="button" onClick={() => { setQuestion(i); box.current?.focus() }} className={`${quiet} text-left`}>{i}</button>)}
          </div>
        </div>
      )}
      <Making text={msg} />
      <TroubleNote trouble={trouble} source="study_ask" />

      {items.length > 0 && (
        <>
          <ul className="mt-6 space-y-4">
            {items.map((item, n) => {
              const a = item.body
              return (
                <li key={item.id ?? `new-${n}-${item.created_at}`} className={`${card} px-5 py-4`}>
                  <h3 dir="auto" className="text-[16px] font-semibold leading-snug break-words">{a.question}</h3>
                  {a.answer && <p dir="auto" className={`${bodyText} mt-2`}>{a.answer}</p>}
                  {SAID[a.status] && <p className={`${bodyText} mt-2`}>{SAID[a.status]}</p>}
                  {a.missing && <p className={`${small} mt-2`}>The lecture does not seem to cover this part: <span dir="auto">{a.missing}</span></p>}
                  {a.quotes.length > 0 && (
                    <div className="mt-4">
                      <p className={`${label} mb-2`}>In the lecturer&rsquo;s words</p>
                      {a.quotes.map((q, i) => (
                        <blockquote key={i} dir="auto" className="border-s-2 dark:border-brand-400/40 border-brand-300 ps-3 mb-2.5 text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/75 text-gray-700">{q}</blockquote>
                      ))}
                    </div>
                  )}
                  {a.cut && <p className={`${small} mt-2`}>This lecture is very long, so only about the first four hours were read.</p>}
                  {item.id && <button type="button" onClick={() => void remove(item.id!)} aria-label={`Remove the question: ${a.question.slice(0, 80)}`} className={`${link} min-h-10 mt-1`}>Remove</button>}
                </li>
              )
            })}
          </ul>
          <p className={`${small} mt-4`}>Answers are made automatically and can be wrong. The quotes are copied from your transcript, so check against those.</p>
        </>
      )}
    </div>
  )
}
