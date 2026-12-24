'use client'

// One lecture, everything about it in one place. History and Home link here
// when the lecture_page switch is on; nobody else is sent to it.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { isElectronNative } from '@/lib/electronNative'
import { markOpened } from '@/lib/studyPlan'
import { useFeature } from '@/lib/useFeature'
import { LectureNotes } from '@/components/LectureNotes'
import { ListenBack } from '@/components/ListenBack'
import { LostMoments } from '@/components/LostMoments'
import { PaywallModal } from '@/components/PaywallModal'
import { TranscriptViewer } from '@/app/(app)/transcript-viewer'
import { AskLecture } from '@/components/lecture/AskLecture'
import { LectureQuiz } from '@/components/lecture/LectureQuiz'
import { card, day, link, primary, Problem, Waiting } from '@/components/GroupUi'

interface Lecture {
  id: string; name: string | null; subject: string | null; transcript: string | null
  transcript_translation: string | null; translation_lang: string | null; started_at: string; source: string | null
}
interface Word { id: string; term: string; definition: string; context: string | null }
type Tab = 'notes' | 'ask' | 'quiz' | 'words' | 'transcript'

export default function LecturePage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const params = useSearchParams()
  const { limits, loaded } = useEntitlements()
  // Both need our server's model, and in the Windows app lectures never leave the computer.
  const native = isElectronNative()
  const askOn = useFeature('ask') && !native, quizOn = useFeature('note_quiz') && !native
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [words, setWords] = useState<Word[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading')
  const [paywall, setPaywall] = useState(false)

  const load = useCallback(async () => {
    const sb = createClient()
    const [s, t] = await Promise.all([
      sb.from('sessions').select('id, name, subject, transcript, transcript_translation, translation_lang, started_at, source').eq('id', id).maybeSingle(),
      sb.from('terms').select('id, term, definition, context').eq('session_id', id).order('created_at'),
    ])
    // A badly formed address reads as "not there", not as a fault.
    if (s.error) { setState(s.error.code === '22P02' ? 'missing' : 'failed'); return }
    if (!s.data) { setState('missing'); return }
    setLecture(s.data as Lecture); setWords((t.data ?? []) as Word[]); setState('ready')
  }, [id])
  useEffect(() => { void load() }, [load])

  const hasTranscript = !!lecture?.transcript
  const tabs: { key: Tab; label: string }[] = [
    { key: 'notes', label: 'Notes' },
    ...(askOn && hasTranscript ? [{ key: 'ask' as const, label: 'Ask' }] : []),
    ...(quizOn && hasTranscript ? [{ key: 'quiz' as const, label: 'Quiz' }] : []),
    { key: 'words', label: `Words${words.length ? ` (${words.length})` : ''}` },
    ...(hasTranscript ? [{ key: 'transcript' as const, label: 'Transcript' }] : []),
  ]
  const wanted = params.get('tab') as Tab | null
  const tab: Tab = tabs.some(t => t.key === wanted) ? wanted! : 'notes'
  // In the address, so Back works and a link can open straight on a tab.
  const show = (t: Tab) => { capture('lecture_tab_opened', { tab: t }); router.replace(`/history/${id}${t === 'notes' ? '' : `?tab=${t}`}`, { scroll: false }) }

  // The same free window as History: older lectures are kept, not shown.
  const locked = !!lecture && loaded && limits.historyDays != null && Date.parse(lecture.started_at) < Date.now() - limits.historyDays * 86_400_000
  const openable = !!lecture && loaded && !locked
  useEffect(() => { if (openable) markOpened(id) }, [openable, id])
  const title = lecture?.name || lecture?.subject || 'Lecture'

  return (
    <main className="ph-no-capture min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 nav-bottom-pad">
      <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-6">
        <Link href="/history" className={`${link} print:hidden`}>← History</Link>
        {state === 'missing' ? <Problem>This lecture is not here. It may have been deleted.</Problem>
          : state === 'failed' ? <Problem retry={() => { setState('loading'); void load() }}>This lecture could not be loaded.</Problem>
          : !lecture || !loaded ? <div className="mt-6"><Waiting /></div> : (
          <>
            <h1 className="text-[28px] font-bold tracking-tight leading-tight mt-3 break-words">{title}</h1>
            <p className="text-[14px] dark:text-white/65 text-gray-600 mt-1">{day(lecture.started_at)}{lecture.subject && lecture.subject !== title ? ` · ${lecture.subject}` : ''}</p>
            {locked ? (
              <div className={`${card} px-6 py-8 mt-6`}>
                <p className="text-[16px] font-semibold mb-1.5">This lecture is from more than {limits.historyDays} days ago</p>
                <p className="text-[15px] leading-relaxed dark:text-white/70 text-gray-700 mb-5">Nothing has been deleted. Pro keeps every lecture open for the whole term.</p>
                <button onClick={() => setPaywall(true)} className={primary}>See Pro</button>
              </div>
            ) : (
              <>
                <div role="tablist" aria-label="Parts of this lecture" className="flex gap-1 mt-5 border-b dark:border-white/[0.08] border-black/[0.1] overflow-x-auto overflow-y-hidden print:hidden">
                  {tabs.map((t, i) => (
                    <button
                      key={t.key} role="tab" id={`tab-${t.key}`} aria-selected={tab === t.key} aria-controls="lecture-part" tabIndex={tab === t.key ? 0 : -1}
                      onClick={() => show(t.key)}
                      onKeyDown={e => {
                        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                        if (!step) return
                        const next = tabs[(i + step + tabs.length) % tabs.length].key
                        show(next); document.getElementById(`tab-${next}`)?.focus()
                      }}
                      className={`shrink-0 px-3.5 py-3 -mb-px text-[14px] font-medium border-b-2 transition-colors ${tab === t.key ? 'border-brand-600 dark:border-brand-400 dark:text-white text-gray-900' : 'border-transparent dark:text-white/60 text-gray-600 hover:dark:text-white hover:text-gray-900'}`}
                    >{t.label}</button>
                  ))}
                </div>
                <div role="tabpanel" id="lecture-part" aria-labelledby={`tab-${tab}`} className="pt-2">
                  {tab === 'notes' && (
                    <>
                      <LectureNotes sessionId={lecture.id} title={title} transcript={lecture.transcript} />
                      <ListenBack sessionId={lecture.id} transcript={lecture.transcript} />
                      <LostMoments sessionId={lecture.id} startedAt={lecture.started_at} transcript={lecture.transcript} />
                      {!hasTranscript && lecture.source !== 'shared_copy' && <p className="mt-6 text-[15px] leading-relaxed dark:text-white/70 text-gray-700">This lecture kept its words but not a transcript, so there are no notes to make from it.</p>}
                    </>
                  )}
                  {tab === 'ask' && <AskLecture sessionId={lecture.id} title={title} transcript={lecture.transcript!} />}
                  {tab === 'quiz' && <LectureQuiz sessionId={lecture.id} title={title} transcript={lecture.transcript!} />}
                  {tab === 'words' && (words.length ? (
                    <dl className={`${card} mt-4 divide-y dark:divide-white/[0.05] divide-black/[0.06]`}>
                      {words.map(w => (
                        <div key={w.id} className="px-5 py-3">
                          <dt className="text-[15px] font-semibold">{w.term}</dt>
                          <dd className="text-[14px] leading-relaxed dark:text-white/75 text-gray-700 mt-0.5">{w.definition}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : <p className="mt-6 text-[15px] dark:text-white/70 text-gray-700">No words were explained in this lecture.</p>)}
                  {tab === 'transcript' && (
                    <div className={`${card} mt-4 px-5 py-4`}>
                      <TranscriptViewer transcript={lecture.transcript!} subject={lecture.subject} year={null} sessionId={lecture.id} terms={words} translation={lecture.transcript_translation} translationLang={lecture.translation_lang} />
                    </div>
                  )}
                </div>
              </>
            )}
            {paywall && <PaywallModal source="lecture_page_locked" onClose={() => setPaywall(false)} />}
          </>
        )}
      </div>
    </main>
  )
}
