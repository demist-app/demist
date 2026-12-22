'use client'

// Asked in the Windows/Mac app, before the first recording, when the computer
// is not set to English (2026-12-22).
//
// The app's speech model only knows English. Given a lecture in another
// language it does not fail: it writes fluent, invented English. A paying
// student's Dutch biology lecture came out as "Come on, Hilda, look" with
// notes headed "Olympic Games", and they cancelled minutes later. About half
// the people who record in the app have a computer in another language. The
// only warning was on the website, before the download.
//
// It never blocks: "Record here anyway" always works.

import { useEffect, useState } from 'react'
import { capture } from '@/lib/analytics'
import { BROWSER_RECORD_URL, rememberEnglishLectures } from '@/lib/lectureLanguagePrompt'

export function LectureLanguageDialog({ onRecordHere, onClose, browserMinutes, browserUsedUp }: {
  onRecordHere: () => void
  onClose: () => void
  // Set when this person's browser recordings would be cut short.
  browserMinutes?: number
  // Free plan with no browser recordings left: say so before they switch.
  browserUsedUp?: boolean
}) {
  const [other, setOther] = useState(false)
  useEffect(() => { capture('lecture_language_asked', { computer_language: navigator.language }) }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const primary = 'block w-full text-center py-3.5 rounded-2xl text-[15px] font-semibold text-white active:scale-[0.97] transition-transform'
  const secondary = 'w-full mt-2.5 py-3 rounded-2xl text-[14px] font-medium dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.10] dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all'

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:px-4 bg-black/30"
      style={{ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lecture-language-title"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-sm dark:bg-[#181121] bg-[#FFFFFF] border dark:border-white/[0.08] border-black/[0.10] rounded-t-[24px] sm:rounded-[24px] shadow-2xl px-6 py-7 animate-step opacity-0"
        style={{ animationFillMode: 'forwards' }}
      >
        <h2 id="lecture-language-title" className="text-[19px] font-bold leading-snug dark:text-white text-gray-900 mb-2">
          {other ? 'Record this one in your browser' : 'Is your lecture in English?'}
        </h2>
        {!other ? (
          <>
            <p className="text-[14px] leading-relaxed dark:text-white/70 text-gray-700 mb-6">
              This app only understands English. A lecture in another language would come out as wrong words.
            </p>
            <button
              onClick={() => { rememberEnglishLectures(); capture('lecture_language_answered', { english: true }); onRecordHere() }}
              className={primary}
              style={{ background: 'var(--accent-solid)' }}
            >
              Yes, it is in English
            </button>
            <button onClick={() => { capture('lecture_language_answered', { english: false }); setOther(true) }} className={secondary}>
              No, another language
            </button>
          </>
        ) : (
          <>
            <p className="text-[14px] leading-relaxed dark:text-white/70 text-gray-700 mb-3">
              Demist in your browser understands Dutch, French, Spanish, German, Italian and many more. Sign in with the same email and your lectures appear in both places.
            </p>
            <p className="text-[13px] leading-relaxed dark:text-white/60 text-gray-600 mb-6">
              In the browser, your audio is sent over the internet to be turned into text.
              {browserUsedUp
                ? ' You have used your free browser recordings, so this needs Pro.'
                : browserMinutes ? ` Free recordings there stop at ${browserMinutes} minutes.` : ''}
            </p>
            {/* The app's shell opens target=_blank links in the real browser. */}
            <a
              href={BROWSER_RECORD_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => { capture('lecture_language_browser_clicked'); onClose() }}
              className={primary}
              style={{ background: 'var(--accent-solid)' }}
            >
              Open Demist in my browser
            </a>
            <button onClick={() => { capture('lecture_language_record_anyway'); onRecordHere() }} className={secondary}>
              Record here anyway
            </button>
          </>
        )}
      </div>
    </div>
  )
}
