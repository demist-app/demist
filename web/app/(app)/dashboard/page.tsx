'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { tabCaptureSupported } from '@/lib/tabCapture'
import { summaryFailureMessage } from '@/lib/summaryFailure'
import { isElectronNative, noSelling } from '@/lib/electronNative'
import { useRecordingSession, LANGUAGE_NAMES, friendlyModelName, type LiveTerm } from '@/lib/recordingSession'

const SummaryViewer = dynamic(() => import('../summary-viewer').then(m => ({ default: m.SummaryViewer })), { ssr: false })
const OnboardingOverlay = dynamic(() => import('@/components/OnboardingOverlay').then(m => ({ default: m.OnboardingOverlay })), { ssr: false })
const SessionReview = dynamic(() => import('@/components/SessionReview').then(m => ({ default: m.SessionReview })), { ssr: false })
const SessionSummary = dynamic(() => import('@/components/SessionSummary').then(m => ({ default: m.SessionSummary })), { ssr: false })
const SurveyModal = dynamic(() => import('@/components/SurveyModal').then(m => ({ default: m.SurveyModal })), { ssr: false })
const MicCheck = dynamic(() => import('@/components/MicCheck').then(m => ({ default: m.MicCheck })), { ssr: false })
import { GuestBackupPrompt } from '@/components/GuestBackupPrompt'
import { ProExpiryNotice } from '@/components/ProExpiryNotice'
import { PaywallModal } from '@/components/PaywallModal'
import { TrialLimitModal } from '@/components/TrialLimitModal'
import { DesktopAppDialog } from '@/components/DesktopAppDialog'
import { LectureLanguageDialog } from '@/components/LectureLanguageDialog'
import { prefersBrowserRecording, rememberBrowserRecording, shouldAskLectureLanguage } from '@/lib/lectureLanguagePrompt'
import { useComfort } from '@/lib/comfortPrefs'
import { detectDesktopPlatform, isMobileUA } from '@/lib/platform'
import { FREE_LECTURE_MINUTES } from '@/lib/webTrial'
import { TranscriptBilingual } from '@/components/TranscriptBilingual'
import { BrandMark } from '@/components/BrandMark'
import { ReadAloudButton } from '@/components/ReadAloudButton'
import { LostMoments } from '@/components/LostMoments'
import { ListenBack, ListenBackChip, useLectureAudioIds } from '@/components/ListenBack'
import { LectureNotes } from '@/components/LectureNotes'
import { SampleLecture } from '@/components/SampleLecture'
import { FirstRecordingGuide, firstGuideEligible } from '@/components/FirstRecordingGuide'
import { useProOffer } from '@/lib/proOffer'
import { LaunchProCard } from '@/components/LaunchProCard'
import { AfterLectureInvite } from '@/components/AfterLectureInvite'
import { FirstWeekOffer } from '@/components/FirstWeekOffer'
import { NextLectureReminder } from '@/components/NextLectureReminder'
import { VideoPausedNote } from '@/components/VideoPausedNote'
import { HomeCards } from '@/components/home/HomeCards'
import { useHoldInstallPrompt } from '@/lib/installPromptGate'
import { SETUP_TEST_KEY } from '@/lib/engineCheck'

function fmtTime(s: number) {
  return `${String(Math.floor(s / 60)).padStart(2,'0')}:${String(s % 60).padStart(2,'0')}`
}

function fmtRelative(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 2) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(diff / 3600000)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(diff / 86400000)
  if (days === 1) return 'Yesterday'
  return `${days}d ago`
}

function sessionLabel(n: number, startedAt: string): string {
  const d = new Date(startedAt)
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `Session ${n} · ${date}`
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export default function Dashboard() {
  // Recording is owned by a provider mounted at the (app) layout level (see
  // lib/recordingSession.tsx) so it survives navigating to other tabs: this
  // page only renders it and keeps its own page-local UI state (scroll
  // position, animation refs, the subject/transcript-view pickers).
  const {
    loading, isRecording, isFinishing, elapsed, systemAudioSilent, switchToMicrophone, liveTerms, setLiveTerms, sessionGlossary, profile, stats,
    recentSessions, sessionGenIds, sessionFailIds, sessionFailReasons, sessionTermLoading,
    recordingError, recordingWarning, videoPaused, sessionSyncWarning, modelWarning, staleShellWarning, wakeLockUnsupported, captureMode, setCaptureMode, capturedTabTitle,
    sentences, translatedSentences, reviewTerms, setReviewTerms, sessionSummary, setSessionSummary, surveyDue, setSurveyDue, sampleDue, setSampleDue, reviewSessionId, sessionSubject, setSessionSubject,
    sessionSubjectRef, recentSubjects, addRecentSubject, paywall, setPaywall,
    webTrialBlocked, setWebTrialBlocked, webTrialRemaining, webLectureCapped, browserLimits, localTranslate, liveTranslateAvailable, translationReady,
    nativeModelsReady, engineCheckSince, nativeModelProgress, nativeModelsError, retryNativeModelPreload,
    vizAnalyserRef, chunkPeakRef, startRecording, stopRecording, dismissTerm, pinTerm, markKnown,
    retrySessionSummarize, toggleExpandSession, lostMarks, markLost,
  } = useRecordingSession()
  const offer = useProOffer()

  // Deep link into the paywall, from the Pro expiry emails:
  // /dashboard?upgrade=pro_expiry&via=email_minus7. Read once, then removed
  // from the address bar so a reload does not reopen it.
  useEffect(() => {
    // From the app's "Open Demist in my browser" (components/LectureLanguageDialog.tsx).
    if (rememberBrowserRecording(window.location.search)) window.history.replaceState(null, '', window.location.pathname)
    const params = new URLSearchParams(window.location.search)
    const upgrade = params.get('upgrade')
    if (!upgrade) return
    const via = params.get('via')
    if (upgrade === 'pro_expiry') capture('pro_expiry_cta_clicked', { via: via ?? 'link' })
    setPaywall(upgrade.replace(/[^a-z0-9_]/gi, '').slice(0, 40) || 'deep_link')
    params.delete('upgrade'); params.delete('via')
    const rest = params.toString()
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // All three on-device models now gate the record button (transcription,
  // term detection, translation - see runNativePreload in
  // lib/recordingSession.tsx), so nativeModelProgress is always genuinely
  // about something the button is waiting on: whichever of the three
  // reported progress most recently. This used to filter down to
  // transcription only, back when it was the sole gate - showing progress
  // for a model that wasn't holding up the button read as naming the wrong
  // cause ("Downloading Hindi translation... 99%" under "preparing", next to
  // a button that in fact just needed transcription). Left as its own
  // variable, rather than inlining nativeModelProgress below, so a future
  // reader finds this reasoning in one place instead of re-deriving it.
  const gatingProgress = nativeModelProgress

  const [transcriptView, setTranscriptView] = useState<'both' | 'source' | 'translated'>('both')
  const [showSubjectInput, setShowSubjectInput] = useState(false)
  const [showMicCheck, setShowMicCheck] = useState(false)
  // Windows browser users are steered to the desktop app at the record button
  // (see DesktopAppDialog). Decided after mount: the UA is not known on the
  // server, and the desktop shell itself loads this same page.
  const [isWindowsWeb, setIsWindowsWeb] = useState(false)
  const [showDesktopPush, setShowDesktopPush] = useState(false)
  const [askLanguage, setAskLanguage] = useState(false)
  // Streaks are opt-in (Settings > Streaks): see comfortPrefs.ts.
  const { showProgress } = useComfort()
  useEffect(() => {
    // Web only, never inside the desktop app. demistNative is the shell's own
    // bridge (every build has it); the Electron UA check is a second guard in
    // case a future shell ever loads the page before the bridge is attached.
    const inDesktopApp = isElectronNative() || /Electron\//.test(navigator.userAgent)
    setIsWindowsWeb(!inDesktopApp && !isMobileUA() && detectDesktopPlatform() === 'windows')
  }, [])
  const limitSheetOpen = !!webTrialBlocked || paywall === 'web_trial_limit'
  const [showSample, setShowSample] = useState(false)
  // Decided once as each recording starts, so the guide does not appear or
  // vanish mid-recording as the recent list refreshes (components/FirstRecordingGuide.tsx).
  const [guideEligible, setGuideEligible] = useState(false)
  // True after a lecture of 5+ minutes has just finished, until the next
  // recording: the moment to show what Pro keeps (components/LaunchProCard.tsx).
  const [afterLecture, setAfterLecture] = useState(false)
  const wasFinishingRef = useRef(false)
  useEffect(() => {
    if (isRecording) setAfterLecture(false)
    if (wasFinishingRef.current && !isFinishing) {
      // elapsed still holds the finished recording's length in seconds.
      if (elapsed >= 300) setAfterLecture(true)
    }
    wasFinishingRef.current = isFinishing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFinishing, isRecording])
  useEffect(() => {
    if (isRecording) setGuideEligible(firstGuideEligible(recentSessions))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording])
  const withAudio = useLectureAudioIds(recentSessions.map(s => s.id))
  // Locked while an on-device transcription check is slow (lib/engineCheck.ts):
  // under 1.5s it never shows, so a warm engine never makes the button flicker.
  // Past a minute the student can record anyway; words catch up when ready.
  const [engineOverride, setEngineOverride] = useState(false)
  const [, setEngineTick] = useState(0)
  useEffect(() => {
    if (engineCheckSince == null) { setEngineOverride(false); return }
    const id = setInterval(() => setEngineTick(t => t + 1), 500)
    return () => clearInterval(id)
  }, [engineCheckSince])
  const engineWaitMs = engineCheckSince == null ? 0 : Date.now() - engineCheckSince
  const engineLocked = nativeModelsReady && engineCheckSince != null && engineWaitMs > 1500 && !engineOverride
  const recordReady = nativeModelsReady && !engineLocked
  // The corner Windows-app prompt would cover the first-run guide below.
  useHoldInstallPrompt(!isRecording && recentSessions.length === 0)
  const beginRecordingFlow = (languageAsked = false) => {
    // The app's speech model is English only (components/LectureLanguageDialog.tsx).
    if (!languageAsked && isElectronNative() && shouldAskLectureLanguage(navigator.language)) { setAskLanguage(true); return }
    // Mic mode only: tab/system-audio capture has its own
    // source and picker, nothing here to test beforehand.
    if (captureMode === 'microphone') setShowMicCheck(true)
    else startRecording(captureMode)
  }
  const pressRecord = () => {
    // With no free browser recordings left, go straight to the
    // trial wall, which leads with the same Windows app. Before
    // (2026-12-03) a blocked student saw the app pitch, pressed
    // "continue in the browser", and hit the wall: two dialogs per
    // click, four times in a row for one heavy user.
    if (isWindowsWeb && webTrialRemaining !== 0 && !prefersBrowserRecording()) { setShowDesktopPush(true); return }
    beginRecordingFlow()
  }
  const [tabCaptureSupportedState, setTabCaptureSupportedState] = useState(false)
  const [isScrolledUp, setIsScrolledUp] = useState(false)

  const ring1Ref = useRef<HTMLSpanElement | null>(null)
  const ring2Ref = useRef<HTMLSpanElement | null>(null)
  const ring3Ref = useRef<HTMLSpanElement | null>(null)
  const barsRef = useRef<HTMLDivElement | null>(null)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const transcriptContainerRef = useRef<HTMLDivElement | null>(null)
  const autoScrollRef = useRef(true)

  useEffect(() => {
    if (!isRecording) return
    const analyser = vizAnalyserRef.current
    if (!analyser) return

    const data = new Uint8Array(analyser.frequencyBinCount)
    const usable = Math.floor(analyser.frequencyBinCount * 0.55)
    const BAR_COUNT = 28

    // Which FFT bins each bar covers.
    //
    // The bars used to point-sample a LINEAR sweep: bar i read bin
    // floor(i * usable / 28), spreading 28 bars evenly across ~13kHz. Speech
    // has almost nothing above about 4kHz, so the top two-thirds of the bars
    // sat at the floor permanently - visibly "half the waves don't move", and
    // it is not a rendering bug, those bins genuinely are empty.
    //
    // Hearing is roughly logarithmic, so the bands are too: each bar covers a
    // constant RATIO of frequency rather than a constant width, which is how
    // every meter that looks alive is built. Bar 0 covers ~80-110Hz, the last
    // ~5-6kHz, so all 28 sit inside the range a voice actually occupies.
    //
    // Each bar also AVERAGES its band instead of sampling one bin: with narrow
    // low bands a single bin can fall between harmonics and read zero while the
    // band around it is loud, which made the low bars flicker.
    const nyquist = (analyser.context?.sampleRate ?? 48000) / 2
    const binOf = (hz: number) =>
      Math.max(0, Math.min(analyser.frequencyBinCount - 1, Math.round((hz / nyquist) * analyser.frequencyBinCount)))
    const LOW_HZ = 80
    const HIGH_HZ = 6000
    const bands: [number, number][] = Array.from({ length: BAR_COUNT }, (_, i) => {
      const lo = LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, i / BAR_COUNT)
      const hi = LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, (i + 1) / BAR_COUNT)
      const a = binOf(lo)
      // At least one bin wide: the lowest bands are narrower than the FFT's
      // resolution, so they would otherwise be empty ranges.
      return [a, Math.max(a + 1, binOf(hi))]
    })

    let raf: number
    const tick = () => {
      analyser.getByteFrequencyData(data)
      let sum = 0; for (let i = 0; i < usable; i++) sum += data[i]
      const level = (sum / usable) / 255
      if (level > chunkPeakRef.current) chunkPeakRef.current = level
      if (ring1Ref.current) ring1Ref.current.style.transform = `scale(${1 + level * 2.8})`
      if (ring2Ref.current) ring2Ref.current.style.transform = `scale(${1 + level * 2.0})`
      if (ring3Ref.current) ring3Ref.current.style.transform = `scale(${1 + level * 1.3})`
      if (btnRef.current) btnRef.current.style.boxShadow = `0 0 ${20 + Math.round(level * 60)}px rgba(124,98,181,${(0.25 + level * 0.4).toFixed(2)})`
      if (barsRef.current) {
        const bars = barsRef.current.children
        for (let i = 0; i < bars.length && i < bands.length; i++) {
          const [from, to] = bands[i]
          let bandSum = 0
          for (let b = from; b < to; b++) bandSum += data[b]
          // Speech rolls off steeply with frequency, so a linear height would
          // leave the upper bars technically alive but visually flat. A gentle
          // curve lifts the quieter high bands into the same visual range as
          // the loud low ones, which is what makes the whole row move together.
          const val = Math.min(1, Math.pow((bandSum / (to - from)) / 255, 0.7) * 1.35)
          ;(bars[i] as HTMLElement).style.height = `${4 + val * 44}px`
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      // Do NOT close ctx here: it's the processing context owned by startRecording/stopRecording
      if (btnRef.current) btnRef.current.style.boxShadow = ''
      if (barsRef.current) Array.from(barsRef.current.children).forEach(b => { (b as HTMLElement).style.height = '4px' })
    }
  }, [isRecording, vizAnalyserRef, chunkPeakRef])

  // Stick to the newest line as it arrives, unless the reader has scrolled up.
  useEffect(() => {
    if (!autoScrollRef.current) return
    const el = transcriptContainerRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [sentences, translatedSentences, transcriptView])

  useEffect(() => {
    setTabCaptureSupportedState(tabCaptureSupported())
    const savedView = localStorage.getItem('demist_transcript_view')
    if (savedView === 'both' || savedView === 'source' || savedView === 'translated') setTranscriptView(savedView)
  }, [])

  const changeTranscriptView = (view: 'both' | 'source' | 'translated') => {
    setTranscriptView(view)
    localStorage.setItem('demist_transcript_view', view)
  }

  // The live bilingual view is on-device only (no cloud fallback, see
  // localTranslateUsable). If the on-device model fails outright, sentences
  // would otherwise sit on the pending "…" marker forever with no visual cue
  // anything's wrong beyond the small note in the toggle bar. Drop back to
  // English-only automatically so the transcript itself doesn't look broken;
  // term definitions keep working regardless, via the cloud fallback. This is
  // a transient override for this session only: setTranscriptView, not
  // changeTranscriptView, so it doesn't overwrite the user's saved preference
  // for future sessions on a device where translation might work fine.
  useEffect(() => {
    if (localTranslate.status === 'error' && transcriptView !== 'source') {
      setTranscriptView('source')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localTranslate.status])

  // ── Live transcript: scroll handling, term highlighting, term-card re-open ──
  // The panel keeps the WHOLE transcript and scrolls, but only the last few
  // lines are visible while you are following the speaker (see the fade ladder
  // in globals.css). Scrolling up hands the panel over to reading: every line
  // goes to full opacity and auto-follow stops until "back to live".

  const handleTranscriptScroll = () => {
    const el = transcriptContainerRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 32
    autoScrollRef.current = atBottom
    setIsScrolledUp(prev => (prev === !atBottom ? prev : !atBottom))
  }

  const scrollToLive = () => {
    const el = transcriptContainerRef.current
    if (el) el.scrollTop = el.scrollHeight
    autoScrollRef.current = true
    setIsScrolledUp(false)
  }

  const openTermCard = (term: string) => {
    const entry = sessionGlossary.find(g => g.term.toLowerCase() === term.toLowerCase())
    if (!entry) return
    const id = `${Date.now()}-${Math.random()}`
    setLiveTerms(prev => [...prev, { id, term: entry.term, definition: entry.definition, dismissing: false }].slice(-3))
    setTimeout(() => {
      setLiveTerms(prev => prev.map(t => t.id === id ? { ...t, dismissing: true } : t))
      setTimeout(() => setLiveTerms(prev => prev.filter(t => t.id !== id)), 380)
    }, 8000)
  }

  // Depth of the fade ladder. globals.css styles ages 0-5 and HIDES age 6, so
  // clamping here at 6 means "older than the ladder" collapses to one hidden
  // step instead of every old line sitting at the last visible opacity - which
  // is what turned the panel into a wall of ghost text. Nothing is dropped
  // from the DOM: the whole transcript is still scrollable.
  const FADE_DEPTH = 6
  const ageOf = (index: number) => Math.min(sentences.length - 1 - index, FADE_DEPTH)

  const handleTranscriptClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (!target.classList.contains('transcript-term')) return
    const term = target.getAttribute('data-term')
    if (term) openTermCard(term)
  }

  const highlightTerms = (text: string): string => {
    const escaped = escapeHtml(text)
    const terms = sessionGlossary.map(g => g.term).filter(Boolean)
    if (!terms.length) return escaped
    const pattern = terms.map(escapeRegExp).sort((a, b) => b.length - a.length).join('|')
    const re = new RegExp(`\\b(${pattern})\\b`, 'gi')
    return escaped.replace(re, m => `<span class="transcript-term" data-term="${escapeHtml(m)}">${m}</span>`)
  }

  const reportDefinition = async (term: string, definition: string) => {
    await createClient().from('definition_reports').insert({ term, definition })
    capture('definition_reported', { chars: term.length })
  }

  if (loading) return (
    <main className="h-dvh sm:h-[calc(100dvh-3.5rem)] dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col overflow-hidden nav-bottom-pad">
      <header className="sm:hidden shrink-0 flex items-center px-6 h-14 border-b dark:border-white/[0.05] border-black/[0.06]">
        <BrandMark />
      </header>
      <div className="flex-1 overflow-y-auto animate-pulse">
        <div className="w-full max-w-4xl mx-auto">
          <div className="flex flex-col items-center pt-12 pb-8 px-6 gap-3">
            <div className="w-[96px] h-[96px] rounded-full dark:bg-white/[0.06] bg-[#F1EEF7]" />
            <div className="h-4 w-32 dark:bg-white/[0.04] bg-[#FFFFFF] rounded-full" />
            <div className="h-3 w-48 dark:bg-white/[0.03] bg-[#FFFFFF] rounded-full" />
          </div>
          <div className="grid grid-cols-2 gap-3 px-4 sm:px-6 pb-5">
            {[0,1].map(i => (
              <div key={i} className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.06] border-black/[0.16] rounded-2xl px-4 py-4">
                <div className="h-2 w-12 dark:bg-white/[0.06] bg-[#F1EEF7] rounded-full mb-3" />
                <div className="h-7 w-14 dark:bg-white/[0.08] bg-[#ECE8F4] rounded-md" />
              </div>
            ))}
          </div>
          <div className="px-4 sm:px-6 pb-4">
            <div className="h-2 w-28 dark:bg-white/[0.05] bg-[#F8F6FB] rounded-full mb-3" />
            <div className="space-y-2">
              {[0,1,2].map(i => (
                <div key={i} className="flex items-center gap-3 dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.06] border-black/[0.16] rounded-2xl px-4 py-3.5">
                  <div className="flex-1 flex flex-col gap-2">
                    <div className="h-3.5 w-36 dark:bg-white/[0.07] bg-[#ECE8F4] rounded-full" />
                    <div className="h-3 w-20 dark:bg-white/[0.05] bg-[#F8F6FB] rounded-full" />
                  </div>
                  <div className="h-5 w-12 dark:bg-white/[0.05] bg-[#F8F6FB] rounded-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  )

  return (
    // h-, not min-h-. This page is a fixed two-pane layout: the transcript and
    // the session cards each scroll INSIDE themselves and the page itself never
    // scrolls. With min-h-dvh the flex-1 transcript just grew the page past the
    // viewport, so the window scrolled, neither pane had a bounded height to
    // scroll within, and the transcript spilled off the bottom behind a browser
    // scrollbar - with the hidden older lines (age 6 still occupies layout
    // space, deliberately, so they can be scrolled back to) padding it out
    // further.
    //
    // The sm: variant subtracts the nav: (app)/layout.tsx wraps this page in
    // `sm:pt-14`, so on desktop a plain 100dvh overflows by exactly the nav's
    // 3.5rem. Below sm the nav is at the bottom instead and nav-bottom-pad
    // reserves its space inside this element.
    <main className="h-dvh sm:h-[calc(100dvh-3.5rem)] dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col overflow-hidden nav-bottom-pad">
      {/* Ambient blobs */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div
          className="absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full bg-brand-700/[0.06] blur-[120px]"
          style={{ animation: 'blob-drift 22s ease-in-out infinite' }}
        />
        <div
          className="absolute -bottom-24 -right-24 w-[380px] h-[380px] rounded-full bg-brand-800/[0.05] blur-[100px]"
          style={{ animation: 'blob-drift 28s ease-in-out infinite reverse' }}
        />
      </div>

      {/* Mobile header */}
      <header className="sm:hidden shrink-0 flex items-center px-6 h-14 border-b dark:border-white/[0.05] border-black/[0.06] relative z-20">
        {isRecording ? (
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
            <span className="font-mono text-[17px] tabular-nums">{fmtTime(elapsed)}{webLectureCapped && <span className="text-[12px] dark:text-white/50 text-gray-500"> of {fmtTime(FREE_LECTURE_MINUTES * 60)}</span>}</span>
          </div>
        ) : (
          <Link href="/dashboard" aria-label="Demist home" className="active:scale-[0.97] transition-transform duration-150"><BrandMark /></Link>
        )}
      </header>

      {/* Body */}
      <div className="flex-1 flex flex-col overflow-y-auto relative z-10">
        {/* Guests only, and never mid-recording: the one moment this must not
            appear is while someone is trying to follow a lecture. */}
        {!isRecording && <GuestBackupPrompt />}
        {/* One Pro message at a time: an offer replaces the notice. */}
        {!isRecording && offer === null && !noSelling() && <ProExpiryNotice onUpgrade={() => setPaywall('pro_expiry')} />}
        {!isRecording && !noSelling() && <div className="px-4"><FirstWeekOffer onOpen={() => setPaywall('first_week_offer')} /></div>}
        {/* Tried it, but not yet in a real lecture: most first recordings are a
            few seconds with nothing playing (components/NextLectureReminder). */}
        {!isRecording && !isFinishing && !reviewTerms && !sessionSummary && recentSessions.length > 0
          && !recentSessions.some(s => s.ended_at && Date.parse(s.ended_at) - Date.parse(s.started_at) >= 5 * 60_000)
          && <NextLectureReminder />}
        {!isRecording && !isFinishing && !reviewTerms && !sessionSummary && !noSelling() && (
          <LaunchProCard
            key={afterLecture ? 'after' : 'launch'}
            trigger={afterLecture ? 'after_lecture' : 'launch'}
            offer={offer}
            sessions={recentSessions}
            onOpen={() => setPaywall(afterLecture ? 'after_lecture_card' : 'launch_card')}
          />
        )}
        {/* Only after a lecture that explained something: nobody recommends
            an app that has just shown them nothing. */}
        {afterLecture && !isRecording && !isFinishing && !reviewTerms && !sessionSummary
          && (recentSessions[0]?.termCount ?? 0) > 0 && <AfterLectureInvite />}
        {isFinishing && !isRecording && !reviewTerms && !sessionSummary && (
          <div className="mx-4 sm:mx-6 mt-4 flex justify-center">
            <div className="w-full max-w-xl rounded-2xl px-4 py-3 text-[13px] leading-relaxed dark:bg-brand-500/10 bg-brand-50 border dark:border-brand-500/25 border-brand-200 dark:text-brand-200 text-brand-900 flex items-center gap-3" role="status" aria-live="polite">
              <span className="w-4 h-4 rounded-full border-2 border-brand-500 border-t-transparent animate-spin shrink-0" aria-hidden />
              Finishing your lecture. Saving what was said and picking out the words for your flashcards.
            </div>
          </div>
        )}
        {isRecording ? (
          <>
            {/* Red ambient glow during recording */}
            <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center z-0">
              <div className="w-[600px] h-[600px] rounded-full bg-brand-500/[0.07] blur-[120px]" />
            </div>

            {wakeLockUnsupported && (
              <div className="relative z-10 mx-4 sm:mx-6 mt-4 bg-brand-50 border border-brand-200 dark:bg-brand-500/10 dark:border-brand-500/25 rounded-lg px-4 py-2 text-sm text-brand-800 dark:text-brand-300">
                Keep your screen on to avoid interrupting the recording.
              </div>
            )}

            {/* Status while recording. These used to render ONLY on the idle
                screen, so every message that exists to explain a recording
                that is not producing text - "preparing on-device
                transcription", the no-audio-from-this-microphone watchdog, a
                native engine that died mid-session - was invisible during the
                one state where it matters. The transcript panel just sat on
                "Transcription will appear here as you speak…" with no way to
                tell "still warming up" from "silently broken". */}
            {/* A pill that fits its text, centred, rather than a full-width
                banner. Most of what lands here is a progress line a few words
                long ("Downloading Hindi translation… 99%"), and stretching that
                across the whole window made a routine, temporary notice look
                like a page-level alert. w-fit keeps a genuinely long message
                (a dead engine, a muted microphone) readable by wrapping inside
                max-w rather than being truncated. */}
            {recordingWarning && (
              <div className="relative z-10 mt-4 px-4 sm:px-6 flex justify-center">
                <div className="w-fit max-w-xl rounded-full px-3.5 py-1.5 text-[12px] leading-snug text-center dark:bg-brand-500/10 bg-brand-50 border dark:border-brand-500/25 border-brand-200 dark:text-brand-300 text-brand-800" role="status">
                  {recordingWarning}
                </div>
              </div>
            )}
            <VideoPausedNote paused={videoPaused} />
            {systemAudioSilent && elapsed >= 10 && (
              <div className="relative z-10 mt-2 px-4 sm:px-6 flex flex-col items-center gap-1.5">
                <button
                  onClick={switchToMicrophone}
                  className="px-4 py-2 rounded-full bg-brand-600 hover:brightness-110 text-white text-[13px] font-semibold transition-[filter]"
                >
                  Switch to microphone
                </button>
                <p className="text-[12px] text-gray-600 dark:text-white/60 text-center">{'In a lecture room? The microphone hears your lecturer. System audio is only for lectures playing on this computer.'}</p>
              </div>
            )}
            {recordingError && (
              <div className="relative z-10 mx-4 sm:mx-6 mt-4 rounded-lg px-4 py-2 text-[13px] leading-relaxed dark:bg-red-500/10 bg-red-50 border dark:border-red-500/25 border-red-200 dark:text-red-300 text-red-700" role="alert">
                {recordingError}
              </div>
            )}
            {/* Its own slot, not recordingWarning: that one is rewritten by the
                on-device capture lifecycle within a second of a recording
                starting, which silently swallowed this notice entirely. */}
            {[sessionSyncWarning, modelWarning, staleShellWarning].filter(Boolean).map((msg, i) => (
              <div key={i} className="relative z-10 mx-4 sm:mx-6 mt-4 rounded-lg px-4 py-2 text-[13px] leading-relaxed dark:bg-brand-500/10 bg-brand-50 border dark:border-brand-500/25 border-brand-200 dark:text-brand-300 text-brand-800" role="status">
                {msg}
              </div>
            ))}

            {/* Visualizer */}
            <div className="shrink-0 flex flex-col items-center justify-center pt-8 pb-2 relative z-10">
              <div className="hidden sm:flex items-center gap-2 mb-6">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                <span className="font-mono text-[20px] tabular-nums">{fmtTime(elapsed)}{webLectureCapped && <span className="text-[12px] dark:text-white/50 text-gray-500"> of {fmtTime(FREE_LECTURE_MINUTES * 60)}</span>}</span>
              </div>

              {capturedTabTitle && (
                <p className="text-xs text-brand-600 mb-4 text-center max-w-xs truncate px-4 dark:text-brand-300">
                  Capturing from: {capturedTabTitle}
                </p>
              )}

              <div className="relative flex items-center justify-center mb-6">
                {/* Plum, not red (2026-10-02). A huge pulsing red button reads as an alarm,
                    which is the wrong signal for an anxious student mid-lecture. The small
                    red dot beside the timer still says "recording" in the usual way. */}
                <span ref={ring1Ref} className="absolute w-[88px] h-[88px] rounded-full bg-brand-500/[0.16]" style={{ willChange: 'transform' }} />
                <span ref={ring2Ref} className="absolute w-[88px] h-[88px] rounded-full bg-brand-500/[0.10]" style={{ willChange: 'transform' }} />
                <span ref={ring3Ref} className="absolute w-[88px] h-[88px] rounded-full bg-brand-500/[0.05]" style={{ willChange: 'transform' }} />
                <button
                  ref={btnRef}
                  onClick={() => stopRecording('user_stop')}
                  aria-label="Stop recording"
                  className="relative z-10 w-[88px] h-[88px] rounded-full bg-brand-600 hover:brightness-110 active:scale-[0.97] flex items-center justify-center transition-colors duration-200 select-none"
                >
                  <StopIcon />
                </button>
              </div>

              <div ref={barsRef} className="flex items-end gap-[2.5px]" style={{ height: '48px' }}>
                {Array.from({ length: 28 }).map((_, i) => (
                  <div
                    key={i}
                    className="w-[3px] rounded-full"
                    style={{ height: '4px', background: `rgba(124, 98, 181, ${0.35 + (i / 28) * 0.45})`, willChange: 'height' }}
                  />
                ))}
              </div>
            </div>

            <LostButton count={lostMarks.length} lastAtMs={lostMarks.at(-1)?.atMs ?? null} onPress={markLost} />

            <FirstRecordingGuide
              eligible={guideEligible}
              hasText={sentences.length > 0}
              cardCount={Math.max(sessionGlossary.length, liveTerms.length)}
              elapsed={elapsed}
              capturingTab={captureMode === 'tab'}
            />

            {!wakeLockUnsupported && (
              <p className="relative z-10 text-[11px] text-gray-600 text-center -mt-1 mb-1 px-4">
                Switching tabs is fine. Your screen stays awake while recording; locking your phone stops the mic.
              </p>
            )}

            {/* Live transcript: fills the space between the recording button and term cards */}
            <div className="flex-1 min-h-[80px] px-4 sm:px-6 py-3 relative z-10">
              <div className="relative h-full flex flex-col">
                {profile?.translate_to && liveTranslateAvailable && (
                  <div className="shrink-0 flex items-center justify-between gap-2 mb-2">
                    <div className="flex dark:bg-white/[0.07] bg-black/[0.06] rounded-full p-1">
                      {([
                        { key: 'source', label: 'English' },
                        { key: 'both', label: 'Both' },
                        { key: 'translated', label: LANGUAGE_NAMES[profile.translate_to] ?? 'Translated' },
                      ] as const).map(({ key, label }) => (
                        <button
                          key={key}
                          onClick={() => changeTranscriptView(key)}
                          className={`text-[11px] font-medium px-2.5 py-1 rounded-full transition-all ${
                            transcriptView === key
                              ? 'bg-brand-500 text-white shadow-sm'
                              : 'text-gray-500 dark:text-white/45 hover:text-gray-700 dark:hover:text-white/65'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {localTranslate.status === 'downloading' && (
                      <span className="text-[11px] text-gray-600 shrink-0" title="A one-time Chrome download shared by every site, not specific to Demist">Chrome downloading translation pack… {localTranslate.progress}%</span>
                    )}
                    {/* The desktop equivalent. Chrome's Translator is excluded
                        in Electron, so the line above never appears there and
                        the app said nothing at all while its own translation
                        model downloaded - which reads as translation being
                        broken rather than a one-time wait. */}
                    {!translationReady && localTranslate.status !== 'downloading' && (
                      <span className="text-[11px] text-gray-600 shrink-0" title="One-time download for this language. Transcription is unaffected.">
                        Preparing translation… first lines stay English
                      </span>
                    )}
                    {localTranslate.status === 'error' && (
                      <span className="text-[11px] text-red-600 dark:text-red-400 shrink-0">Live translation unavailable, term definitions still translated</span>
                    )}
                  </div>
                )}
                {/* A fixed ladder of the most recent lines, anchored to the
                    bottom and clipped — NOT a growing, scrollable log.
                    Everything said is still saved and readable in History;
                    this panel is the live view.

                    It used to render every sentence of the session into an
                    overflow-y-auto box. The fade ladder in globals.css only
                    defines ages 0-5, so from the seventh line onwards every
                    older line sat at the same 0.10 opacity, stacking up
                    forever behind a scrollbar: a wall of near-invisible text
                    that the user had to scroll to follow, and that grew worse
                    the longer the lecture ran. Rendering exactly as many
                    lines as the ladder has steps is what makes it a ladder. */}
                <div
                  ref={transcriptContainerRef}
                  onScroll={handleTranscriptScroll}
                  onClick={handleTranscriptClick}
                  className={`transcript-container flex-1 min-h-0 overflow-y-auto ${isScrolledUp ? 'scrolled-up' : ''}`}
                >
                  {sentences.length === 0 && (
                    <p className="text-[13px] dark:text-white/60 text-gray-700 italic">Transcription will appear here as you speak…</p>
                  )}
                  {profile?.translate_to && liveTranslateAvailable && transcriptView === 'both' && (
                    <TranscriptBilingual
                      pairs={sentences.map((s, i) => ({
                        srcHtml: highlightTerms(s),
                        tgt: translatedSentences[i] ?? null,
                      }))}
                      lang={profile.translate_to}
                    />
                  )}
                  {(!profile?.translate_to || !liveTranslateAvailable || transcriptView === 'source') && (
                    sentences.map((sentence, i) => (
                      <p
                        key={i}
                        data-age={ageOf(i)}
                        className="text-[calc(0.875rem*var(--df-scale))] leading-relaxed mb-1 transition-opacity duration-500"
                        dangerouslySetInnerHTML={{ __html: highlightTerms(sentence) }}
                      />
                    ))
                  )}
                  {profile?.translate_to && liveTranslateAvailable && transcriptView === 'translated' && (
                    sentences.map((_, i) => {
                      const tgt = translatedSentences[i]
                      return (
                        <p
                          key={i}
                          data-age={ageOf(i)}
                          dir={profile.translate_to === 'ar' ? 'rtl' : undefined}
                          className="text-[calc(0.875rem*var(--df-scale))] leading-relaxed mb-1 transition-opacity duration-500 dark:text-brand-300/80 text-brand-700"
                        >
                          {tgt === null ? <span className="dark:text-white/25 text-gray-400">⋯</span> : tgt}
                        </p>
                      )
                    })
                  )}
                </div>
                {isScrolledUp && (
                  <button
                    onClick={scrollToLive}
                    className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 bg-brand-500 text-white text-[12px] font-medium px-3.5 py-1.5 rounded-full shadow-lg"
                  >
                    back to live ↓
                  </button>
                )}
              </div>
            </div>

            {sessionGlossary.length > 0 && (
              <div className="shrink-0 px-4 sm:px-6 pb-4 max-h-[32vh] overflow-y-auto">
                <p className="text-[10px] font-bold tracking-[0.18em] text-gray-600 uppercase mb-3 sticky top-0 dark:bg-[#110B1C] bg-[#F3F0F8]">
                  This Session
                </p>
                <div className="space-y-2">
                  {sessionGlossary.map((t, i) => (
                    <div key={i} className="flex gap-3 dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.16] rounded-xl px-3 py-2.5">
                      <div className="min-w-0">
                        <span className="text-[calc(0.8125rem*var(--df-scale))] font-semibold dark:text-white/90 text-gray-900">{t.term}</span>
                        <p className="text-[calc(0.75rem*var(--df-scale))] dark:text-white/60 text-gray-700 mt-0.5 leading-relaxed">{t.definition}</p>
                        {t.translation && (
                          <p className="text-[calc(0.75rem*var(--df-scale))] dark:text-brand-400/80 text-brand-700 mt-0.5 leading-relaxed">{t.translation}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          /* Home mode */
          <div className="flex-1 overflow-y-auto">
          <div className="w-full max-w-4xl mx-auto flex flex-col">

            {/* Mic hero */}
            <div className="flex flex-col items-center pt-16 pb-8 px-4 sm:px-6 animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>
              <div className="relative flex items-center justify-center mb-5">
                <span className="absolute w-[130px] h-[130px] rounded-full bg-brand-600/[0.08]" style={{ animation: 'glow-float 4s ease-in-out infinite' }} />
                <span className="absolute w-[162px] h-[162px] rounded-full bg-brand-600/[0.05]" style={{ animation: 'glow-float 4s ease-in-out -1.3s infinite' }} />
                <span className="absolute w-[194px] h-[194px] rounded-full bg-brand-600/[0.025]" style={{ animation: 'glow-float 4s ease-in-out -2.7s infinite' }} />
                <button
                  ref={btnRef}
                  onClick={() => {
                    if (!recordReady) return
                    pressRecord()
                  }}
                  disabled={!recordReady}
                  aria-label={recordReady ? 'Start recording' : nativeModelsError ? 'Demist could not get ready' : 'Getting ready'}
                  className="relative z-10 w-[96px] h-[96px] rounded-full dark:bg-white/[0.08] bg-[#FFFFFF] border border-brand-500/40 hover:bg-brand-500/10 hover:border-brand-500/60 hover:shadow-[0_0_48px_rgba(91,63,143,0.30)] dark:hover:shadow-[0_0_48px_rgba(195,178,234,0.30)] active:scale-[0.97] flex items-center justify-center transition-all duration-200 select-none shadow-sm disabled:opacity-40 disabled:pointer-events-none disabled:hover:shadow-none"
                >
                  <MicIcon />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <p className="dark:text-white/90 text-gray-900 font-semibold text-[17px]">
                  {recordReady
                    ? sessionSubject ? `Ready for ${sessionSubject}` : 'Start recording'
                    : nativeModelsError ? 'Couldn\'t get ready' : 'Getting ready…'}
                </p>
                {recordReady && (
                  <button
                    onClick={() => setShowSubjectInput(true)}
                    aria-label="Change subject"
                    className="p-1 -m-1 rounded-full text-gray-500 dark:text-white/40 hover:text-gray-700 dark:hover:text-white/70 transition-colors"
                  >
                    <EditIcon />
                  </button>
                )}
              </div>
              {engineLocked ? (
                <div className="w-full max-w-[240px] mt-2.5 flex flex-col items-center gap-2" role="status">
                  <p className="text-gray-600 text-[12px] text-center">{'Getting transcription ready on this computer. This usually takes a few seconds.'}</p>
                  <div className="w-full h-1 rounded-full dark:bg-white/[0.08] bg-black/[0.08] overflow-hidden">
                    <div className="h-full w-1/3 rounded-full bg-brand-500 animate-pulse" />
                  </div>
                  {engineWaitMs > 60_000 && (
                    <button
                      onClick={() => { capture('engine_check_record_anyway', { waited_s: Math.round(engineWaitMs / 1000) }); setEngineOverride(true) }}
                      className="text-[12px] font-medium text-brand-600 dark:text-brand-400 hover:opacity-80 transition-opacity px-3 py-1 rounded-full border dark:border-brand-500/30 border-brand-600/30"
                    >
                      {'Record anyway, words will catch up'}
                    </button>
                  )}
                </div>
              ) : recordReady ? (
                <>
                  <p className="text-gray-600 text-[13px] mt-1.5">Tap the mic before your next lecture</p>
                  {/* Quiet, shown before the wall rather than as an ambush -
                      null on desktop/Linux/mobile, where there's no cap. */}
                  {(webTrialRemaining !== null || webLectureCapped) && (
                    <p className="text-gray-500 dark:text-white/50 text-[12px] mt-1 text-center max-w-[300px]">
                      {webTrialRemaining !== null
                        ? <>{webTrialRemaining} free browser recording{webTrialRemaining === 1 ? '' : 's'} left{webLectureCapped && `, up to ${FREE_LECTURE_MINUTES} minutes each`}</>
                        : `Until you subscribe, browser recordings are up to ${FREE_LECTURE_MINUTES} minutes each`}
                    </p>
                  )}
                </>
              ) : nativeModelsError ? (
                <div className="w-full max-w-[240px] mt-2.5 flex flex-col items-center gap-2">
                  <p className="text-red-600 dark:text-red-400 text-[12px] text-center">{nativeModelsError}</p>
                  <button
                    onClick={retryNativeModelPreload}
                    className="text-[12px] font-medium text-brand-600 dark:text-brand-400 hover:opacity-80 transition-opacity px-3 py-1 rounded-full border dark:border-brand-500/30 border-brand-600/30"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <div className="w-full max-w-[220px] mt-2.5">
                  <p className="text-gray-600 text-[12px] text-center mb-1.5">
                    {gatingProgress
                      ? `${gatingProgress.downloading ? 'Downloading' : 'Preparing'} ${friendlyModelName(gatingProgress.label)}… ${gatingProgress.pct}%`
                      : 'Getting ready…'}
                  </p>
                  <div className="h-1 rounded-full dark:bg-white/[0.08] bg-black/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-brand-500 transition-all duration-300"
                      style={{ width: `${gatingProgress?.pct ?? 8}%` }}
                    />
                  </div>
                  <p className="text-gray-500 text-[11px] text-center mt-1.5">One-time setup. Only needed the first time, or after you change a setting.</p>
                </div>
              )}

              {/* Subject picker: only shown while actively editing (or before any subject is set).
                  Quick-pick chips sit below the free-text input, populated from the user's own
                  recent subjects - added because real usage data showed every user with sessions
                  so far had used exactly ONE subject string across all of them, and a freeform
                  box defaulting to "whatever was typed last" is a plausible reason someone
                  studying more than one thing (a double major, several classes) never bothers
                  switching. Chips use onMouseDown + preventDefault, not onClick alone: a plain
                  click fires the input's onBlur first, which hides this whole block (and the
                  chip with it) before the click can register. */}
              {(showSubjectInput || !sessionSubject) && (
                <div className="w-full max-w-xs mt-4">
                  <input
                    type="text"
                    value={sessionSubject}
                    onChange={e => { sessionSubjectRef.current = e.target.value; setSessionSubject(e.target.value) }}
                    onBlur={() => {
                      setShowSubjectInput(false)
                      addRecentSubject(sessionSubject)
                      capture('session_subject_selected', { source: showSubjectInput ? 'new' : 'default' })
                    }}
                    placeholder={profile?.course || 'Subject or module'}
                    className="w-full dark:bg-white/[0.05] bg-[#F8F6FB] border dark:border-white/[0.10] border-black/[0.13] rounded-2xl px-4 py-2.5 text-[13px] dark:text-white text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand-500/50 transition-colors"
                    autoFocus={showSubjectInput}
                  />
                  {recentSubjects.filter(s => s !== sessionSubject).length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {recentSubjects.filter(s => s !== sessionSubject).map(s => (
                        <button
                          key={s}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => {
                            sessionSubjectRef.current = s
                            setSessionSubject(s)
                            addRecentSubject(s)
                            setShowSubjectInput(false)
                            capture('session_subject_selected', { source: 'quick_pick' })
                          }}
                          className="text-[12px] px-2.5 py-1 rounded-full border transition-colors dark:bg-white/[0.04] bg-[#F1EEF7] dark:border-white/[0.08] border-black/[0.12] dark:text-gray-400 text-gray-600 hover:border-brand-500/40"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Capture mode toggle. Selected = white tab, not a plum pill (2026-10-18):
                  as a solid plum pill it looked like the start button, and 6 people
                  rage-clicked "Live mic capture" trying to begin recording. */}
              <div className="mt-4 w-full max-w-xs">
                <div className="flex dark:bg-white/[0.07] bg-black/[0.06] rounded-full p-1">
                  <button
                    onClick={() => setCaptureMode('microphone')}
                    className={`flex-1 text-[13px] font-medium px-4 py-2.5 rounded-full transition-all duration-200 active:scale-[0.97] ${
                      captureMode === 'microphone'
                        ? 'dark:bg-white/[0.14] bg-white dark:text-white text-brand-700 shadow-sm'
                        : 'text-gray-500 dark:text-white/45 hover:text-gray-700 dark:hover:text-white/65'
                    }`}
                  >
                    Live mic capture
                  </button>
                  <Tooltip content={
                    tabCaptureSupportedState
                      ? isElectronNative()
                        ? 'Captures all audio playing on this PC (Windows), not just one tab or app'
                        : "When the sharing dialog opens, make sure to tick 'Share tab audio'"
                      : isElectronNative()
                        ? 'Not available on this platform in the desktop app'
                        : 'Not supported on this browser, try a desktop browser instead'
                  }>
                    <button
                      onClick={() => tabCaptureSupportedState && setCaptureMode('tab')}
                      disabled={!tabCaptureSupportedState}
                      className={`flex-1 text-[13px] font-medium px-4 py-2.5 rounded-full transition-all duration-200 active:scale-[0.97] ${
                        !tabCaptureSupportedState
                          ? 'text-gray-400 dark:text-white/20 cursor-not-allowed'
                          : captureMode === 'tab'
                            ? 'dark:bg-white/[0.14] bg-white dark:text-white text-brand-700 shadow-sm'
                            : 'text-gray-500 dark:text-white/45 hover:text-gray-700 dark:hover:text-white/65'
                      }`}
                    >
                      {isElectronNative() ? 'System audio' : 'Tab capture'}
                    </button>
                  </Tooltip>
                </div>
                <p className="text-[12px] text-gray-500 dark:text-white/60 text-center mt-2 leading-relaxed">
                  {captureMode === 'microphone'
                    ? 'Uses your microphone'
                    : isElectronNative()
                      ? 'For lectures playing on this computer (Teams, Zoom, a recording). In a lecture room, use the microphone.'
                      : <>Pick the tab playing audio, tick <span className="text-gray-700 dark:text-white/70 font-medium">Share tab audio</span>, and Demist listens in.</>}
                </p>
              </div>
              {recordingWarning && (
                <p className="mt-3 text-brand-500 text-[12px] text-center max-w-xs leading-relaxed" role="status">{recordingWarning}</p>
              )}
              {recordingError && (
                <p className="mt-2 text-red-600 dark:text-red-400 text-[13px] text-center max-w-xs" role="alert">{recordingError}</p>
              )}
              {/* Survives the end of a recording on purpose: "this session could
                  not be saved" is most worth reading once the user has stopped
                  and is looking at a History page that will not list it. */}
              {[sessionSyncWarning, modelWarning, staleShellWarning].filter(Boolean).map((msg, i) => (
                <p key={i} className="mt-2 text-brand-500 text-[12px] text-center max-w-xs leading-relaxed" role="status">{msg}</p>
              ))}
            </div>

            {/* Next class, dates, where they left off. Nothing at all with its switches off. */}
            {!isFinishing && !reviewTerms && !sessionSummary && <HomeCards busy={showMicCheck || showSubjectInput} />}

            {/* Stats */}
            <div className="grid grid-cols-2 gap-3 px-4 sm:px-6 pb-5 animate-step opacity-0" style={{ animationDelay: '60ms', animationFillMode: 'forwards' }}>
              {stats.dueFlashcards > 0 && (
                <Link
                  href="/flashcards"
                  className="col-span-2 flex items-center justify-between dark:bg-brand-500/[0.07] bg-brand-50 dark:border-brand-500/20 border-brand-300/70 border rounded-2xl px-4 py-3.5 dark:hover:bg-brand-500/[0.11] hover:bg-brand-100 transition-all group"
                >
                  <div>
                    <p className="text-[14px] font-semibold dark:text-brand-300 text-brand-800">{stats.dueFlashcards} flashcard{stats.dueFlashcards !== 1 ? 's' : ''} due</p>
                    <p className="text-[12px] dark:text-brand-400/50 text-brand-700/80 mt-0.5">
                      {showProgress && stats.streak > 1 ? `Keep your ${stats.streak}-day streak going` : 'A few minutes now helps them stick'}
                    </p>
                  </div>
                  <span className="dark:text-brand-400/60 text-brand-700/50 dark:group-hover:text-brand-300 group-hover:text-brand-900 transition-colors text-[20px] leading-none">›</span>
                </Link>
              )}
              {showProgress && <div className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.16] rounded-2xl px-4 py-4">
                <div className="flex items-center gap-1.5 mb-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-brand-500" />
                  <p className="text-[11px] text-gray-600 uppercase tracking-[0.12em]">Streak</p>
                </div>
                <p className="text-[28px] font-bold leading-none text-brand-700 dark:text-brand-400">
                  {stats.streak}<span className="text-[14px] font-normal text-gray-600 ml-1">{stats.streak === 1 ? 'day' : 'days'}</span>
                </p>
              </div>}
              <div className={`${showProgress ? '' : 'col-span-2 '}dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.16] rounded-2xl px-4 py-4`}>
                <div className="flex items-center gap-1.5 mb-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-brand-500" />
                  <p className="text-[11px] text-gray-600 uppercase tracking-[0.12em]">This week</p>
                </div>
                <p className="text-[28px] font-bold leading-none dark:text-brand-400 text-brand-700">
                  {stats.termsThisWeek}<span className="text-[14px] font-normal text-gray-600 ml-1">{stats.termsThisWeek === 1 ? 'concept' : 'concepts'}</span>
                </p>
              </div>
            </div>

            {/* Recent sessions */}
            <div className="px-4 sm:px-6 pb-4 animate-step opacity-0" style={{ animationDelay: '120ms', animationFillMode: 'forwards' }}>
              {recentSessions.length > 0 ? (
                <>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-[11px] font-bold tracking-[0.18em] text-gray-600 uppercase">Recent Sessions</p>
                    <Link href="/history" className="text-[12px] text-brand-500/70 hover:dark:text-brand-400 text-brand-700 transition-colors dark:text-brand-300">See all</Link>
                  </div>
                  <div className="space-y-2">
                    {recentSessions.map(s => (
                      <div key={s.id} className="dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.16] rounded-2xl overflow-hidden hover:bg-brand-500/[0.04] hover:border-brand-500/[0.15] transition-colors duration-200">
                        {/* Opens for a recording or a transcript too, not only for words:
                            notes and listen back live inside, and a lecture with
                            no words used to have no way in to them. */}
                        <div
                          onClick={() => (s.termCount > 0 || withAudio.has(s.id) || !!s.transcript) && toggleExpandSession(s.id)}
                          className={`flex items-center gap-3 px-4 py-3.5 ${s.termCount > 0 || withAudio.has(s.id) || s.transcript ? 'cursor-pointer' : ''}`}
                        >
                          <div className="flex-1 min-w-0">
                            <p className={`text-[14px] font-semibold truncate ${s.name ? 'dark:text-white/90 text-gray-900' : 'text-gray-600'}`}>
                              {s.name || sessionLabel(s.sessionNumber, s.started_at)}
                            </p>
                            <p className="text-[12px] text-gray-600 mt-0.5 flex items-center gap-2">{fmtRelative(s.started_at)}{withAudio.has(s.id) && <ListenBackChip />}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {s.termCount > 0 && (
                              <span className="bg-brand-500/10 border border-brand-500/20 rounded-full px-2.5 py-0.5 text-[12px] font-semibold dark:text-brand-400 text-brand-700 tabular-nums">
                                {s.termCount}
                              </span>
                            )}
                            {(s.termCount > 0 || withAudio.has(s.id) || !!s.transcript) && <DashChevron expanded={s.expanded} />}
                          </div>
                        </div>

                        {s.expanded && (
                          <div className="px-4 pb-4 border-t dark:border-white/[0.04] border-black/[0.05]">
                            <LectureNotes sessionId={s.id} title={s.name || s.subject || 'Lecture notes'} transcript={s.transcript ?? null} />
                            <ListenBack sessionId={s.id} transcript={s.transcript ?? null} />
                            <LostMoments sessionId={s.id} startedAt={s.started_at} transcript={s.transcript ?? null} />
                            {s.synopsis ? (
                              <div className="pt-3">
                                <SummaryViewer synopsis={s.synopsis} sessionId={s.id} subject={profile?.course ?? null} year={profile?.year_of_study ?? null} />
                              </div>
                            ) : sessionGenIds.has(s.id) ? (
                              <p className="text-[12px] dark:text-white/60 text-gray-700 pt-3">Generating summary...</p>
                            ) : sessionFailIds.has(s.id) ? (
                              <div className="flex items-center gap-3 pt-3">
                                <p className="text-[12px] dark:text-white/60 text-gray-700">{summaryFailureMessage(sessionFailReasons[s.id])}</p>
                                <button onClick={() => retrySessionSummarize(s)} className="text-[12px] text-brand-500 hover:dark:text-brand-400 text-brand-700 transition-colors shrink-0 dark:text-brand-300">Retry</button>
                              </div>
                            ) : null}

                            {sessionTermLoading === s.id && (
                              <p className="dark:text-white/60 text-gray-700 text-[13px] pt-3">Loading...</p>
                            )}
                            {s.terms && s.terms.length > 0 && (
                              <div className="pt-3">
                                <p className="text-[10px] font-bold tracking-[0.15em] text-gray-600 uppercase mb-2">Words</p>
                                <div className="space-y-1.5">
                                  {s.terms.slice(0, 3).map(t => (
                                    <p key={t.id} className="text-[13px] dark:text-white/60 text-gray-700 leading-snug">
                                      <span className="dark:text-white/70 text-gray-700 font-medium">{t.term}</span>
                                      {' '}- {t.definition}
                                    </p>
                                  ))}
                                </div>
                                {s.terms.length > 3 && (
                                  <Link href={`/history?session=${s.id}`} className="inline-block mt-2 text-[12px] text-brand-500 hover:dark:text-brand-400 text-brand-700 transition-colors dark:text-brand-300">
                                    +{s.terms.length - 3} more words in History
                                  </Link>
                                )}
                              </div>
                            )}
                            {s.terms && s.terms.length === 0 && (
                              <p className="dark:text-white/60 text-gray-700 text-[13px] pt-3">No words detected.</p>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center py-8 text-center gap-5">
                  <div>
                    <p className="text-gray-600 text-[14px] font-medium mb-1">No sessions yet</p>
                    <p className="dark:text-white/60 text-gray-700 text-[13px]">Hit record before your next lecture. Demist transcribes it, explains unfamiliar terms, and reads it back for you.</p>
                  </div>
                  <button
                    onClick={() => setShowSample(true)}
                    className="px-5 py-2.5 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150"
                  >
                    See it work in 30 seconds
                  </button>
                  <div className="w-full max-w-xs flex flex-col gap-2 text-left">
                    {[
                      { n: '1', text: 'Tap the mic at the top of this page' },
                      { n: '2', text: 'Unfamiliar terms appear on screen as you listen' },
                      { n: '3', text: 'Your glossary and flashcards build automatically' },
                    ].map(({ n, text }) => (
                      <div key={n} className="flex items-start gap-3 px-4 py-3 rounded-xl dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.06] border-black/[0.10]">
                        <span className="w-5 h-5 rounded-full bg-brand-500/20 dark:text-brand-400 text-brand-700 text-[11px] font-bold flex items-center justify-center shrink-0 mt-[1px]">{n}</span>
                        <p className="text-[13px] text-gray-600 leading-snug">{text}</p>
                      </div>
                    ))}
                  </div>
                  {tabCaptureSupportedState && (
                    <p className="text-[12px] dark:text-white/60 text-gray-700 max-w-xs leading-relaxed">
                      {isElectronNative()
                        ? <>On Zoom or in an online lecture? Switch to <span className="dark:text-white/60 text-gray-800 font-medium">System audio</span> above to capture it directly, without needing your microphone.</>
                        : <>On Zoom or in an online lecture? Switch to <span className="dark:text-white/60 text-gray-800 font-medium">Tab capture</span> above to capture the audio directly from your browser.</>}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
          </div>
        )}
      </div>

      {askLanguage && (
        <LectureLanguageDialog
          browserMinutes={browserLimits().capped ? FREE_LECTURE_MINUTES : undefined}
          browserUsedUp={browserLimits().usedUp}
          onClose={() => setAskLanguage(false)}
          onRecordHere={() => { setAskLanguage(false); beginRecordingFlow(true) }}
        />
      )}

      {showDesktopPush && (
        <DesktopAppDialog
          browserMinutes={webLectureCapped ? FREE_LECTURE_MINUTES : undefined}
          appFirst={webLectureCapped && recentSessions.length === 0}
          onClose={() => setShowDesktopPush(false)}
          onContinueInBrowser={() => { setShowDesktopPush(false); beginRecordingFlow() }}
        />
      )}

      {(showSample || (sampleDue && !reviewTerms && !sessionSummary && !paywall && !isRecording)) && (
        <SampleLecture
          source={showSample ? 'empty_dashboard' : 'short_recording'}
          sound={showSample}
          onClose={() => { setShowSample(false); setSampleDue(false) }}
          onRecord={() => { setShowSample(false); setSampleDue(false); if (recordReady) pressRecord() }}
        />
      )}

      {showMicCheck && (
        <MicCheck
          subject={sessionSubject}
          course={profile?.course}
          supportNeed={profile?.support_need}
          onSubject={s => { sessionSubjectRef.current = s; setSessionSubject(s); addRecentSubject(s) }}
          onStart={() => { setShowMicCheck(false); startRecording('microphone') }}
          onCancel={() => setShowMicCheck(false)}
          firstTime={recentSessions.length === 0 && typeof window !== 'undefined' && !localStorage.getItem(SETUP_TEST_KEY)}
          onUseSystemAudio={tabCaptureSupportedState ? () => { setShowMicCheck(false); setCaptureMode('tab'); startRecording('tab') } : undefined}
        />
      )}

      {webTrialBlocked && (
        <TrialLimitModal
          gate={webTrialBlocked}
          onClose={() => setWebTrialBlocked(null)}
          onUpgrade={() => { setWebTrialBlocked(null); setPaywall('web_trial_limit') }}
        />
      )}

      {paywall && <PaywallModal source={paywall} onClose={() => setPaywall(null)} />}

      {/* End-of-session flashcard review. Waits for the free-limit message and
          its Pro sheet: the lecture may still be going on. */}
      {reviewTerms && !limitSheetOpen && <SessionReview terms={reviewTerms} sessionId={reviewSessionId} onClose={() => setReviewTerms(null)} />}
      {sessionSummary && !limitSheetOpen && <SessionSummary outcome={sessionSummary} captureMode={captureMode} onClose={() => setSessionSummary(null)} />}
      {/* Last in line: only once every other end-of-session sheet has closed. */}
      {surveyDue && !reviewTerms && !sessionSummary && !paywall && !webTrialBlocked && !isRecording && (
        <SurveyModal onClose={() => setSurveyDue(false)} />
      )}

      {/* First-time onboarding */}
      <OnboardingOverlay />

      {/* Term overlay */}
      <div className="term-overlay-bottom fixed inset-x-0 flex flex-col gap-3 items-center px-4 sm:px-5 z-50 pointer-events-none">
        {liveTerms.map(t => (
          <TermCard
            key={t.id}
            {...t}
            onDismiss={() => dismissTerm(t.id)}
            onKnown={() => markKnown(t)}
            onPin={() => pinTerm(t.id)}
            onReport={() => reportDefinition(t.term, t.definition)}
          />
        ))}
      </div>
    </main>
  )
}

function TermCard({
  term,
  definition,
  translation,
  dismissing,
  pinned,
  onDismiss,
  onKnown,
  onPin,
  onReport,
}: Omit<LiveTerm, 'id'> & { onDismiss: () => void; onKnown: () => void; onPin: () => void; onReport: () => void }) {
  const [reported, setReported] = useState(false)
  return (
    <div className={`pointer-events-auto w-full max-w-[420px] ${dismissing ? 'animate-slide-down' : 'animate-slide-up'}`}>
      <div
        onClick={onPin}
        className={`rounded-2xl px-5 py-4 dark:bg-[#181121]/96 bg-[#FFFFFF]/96 border cursor-pointer ${pinned ? 'dark:border-brand-500/40 border-brand-500/60' : 'dark:border-brand-500/[0.18] border-brand-400/40'}`}
        style={{
          backdropFilter: 'blur(28px)',
          WebkitBackdropFilter: 'blur(28px)',
          boxShadow: '0 8px 40px rgba(0,0,0,0.20), 0 1px 0 rgba(255,255,255,0.04) inset',
        }}
      >
        <div className="flex items-start gap-3">
          {/* Amber left accent bar */}
          <div className="w-[3px] self-stretch rounded-full shrink-0 dark:bg-brand-400 bg-brand-600" />

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-3 mb-1.5">
              <p className="text-[10px] font-bold tracking-[0.18em] uppercase dark:text-brand-400/70 text-brand-700/80">
                {pinned ? 'Pinned' : 'Just detected'}
              </p>
              <button
                onClick={e => { e.stopPropagation(); onDismiss() }}
                aria-label="Dismiss"
                className="dark:text-white/25 text-gray-400 dark:hover:text-white/60 hover:text-gray-600 transition-colors shrink-0 text-[18px] leading-none mt-[-1px]"
              >
                ×
              </button>
            </div>
            <p className="text-[15px] font-semibold truncate dark:text-white/95 text-gray-900">{term}</p>
            <p className="text-[calc(0.8125rem*var(--df-scale))] leading-relaxed mt-1 dark:text-white/55 text-gray-600">{definition}</p>
            {translation && (
              <p className="text-[13px] leading-relaxed mt-1 dark:text-brand-300/80 text-brand-700">{translation}</p>
            )}
          </div>
        </div>

        <div className="mt-3 pt-2.5 border-t dark:border-white/[0.06] border-black/[0.07] ml-[15px] flex items-center justify-between">
          <div className="flex items-center gap-4">
            <ReadAloudButton text={`${term}. ${definition}`} label={`Read ${term} aloud`} />
            <button
              onClick={e => { e.stopPropagation(); onKnown() }}
              className="text-[12px] dark:text-white/60 text-gray-500 dark:hover:text-brand-400 hover:text-brand-700 transition-colors"
            >
              I already know this
            </button>
          </div>
          {reported ? (
            <span className="text-[11px] text-gray-600 dark:text-white/25">Reported ✓</span>
          ) : (
            <button
              onClick={e => { e.stopPropagation(); onReport(); setReported(true) }}
              className="text-[11px] text-gray-400 dark:text-white/30 hover:text-red-500 transition-colors"
            >
              Report
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Tooltip({ content, children }: { content: string; children: React.ReactNode }) {
  return (
    <span className="relative inline-flex group">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-max max-w-[220px] text-center text-[11px] leading-snug px-2.5 py-1.5 rounded-lg dark:bg-white/10 bg-gray-900 text-white opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-20"
      >
        {content}
      </span>
    </span>
  )
}

function MicIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="dark:text-gray-200 text-gray-800">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </svg>
  )
}

function EditIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  )
}

// "I'm lost" (2026-10-07). One tap marks this moment of the lecture; press it
// as often as needed. Afterwards each mark shows the transcript and terms
// from around it (LostMoments). Deliberately quiet: no dialog, no question,
// just a short "Marked at 12:34" so the student knows it worked.
function LostButton({ count, lastAtMs, onPress }: { count: number; lastAtMs: number | null; onPress: () => void }) {
  const [justMarked, setJustMarked] = useState(false)
  useEffect(() => {
    if (!count) return
    setJustMarked(true)
    const t = setTimeout(() => setJustMarked(false), 3500)
    return () => clearTimeout(t)
  }, [count])
  const at = lastAtMs !== null ? fmtTime(Math.floor(lastAtMs / 1000)) : ''
  return (
    <div className="relative z-10 flex flex-col items-center gap-1.5 mb-3 px-4">
      <button
        onClick={onPress}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-[14px] font-semibold border dark:border-brand-400/40 border-brand-600/40 dark:text-brand-300 text-brand-700 dark:bg-brand-500/10 bg-white hover:bg-brand-50 dark:hover:bg-brand-500/20 active:scale-[0.96] transition-all"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 22V4" /><path d="M4 4h11l-1.5 4L15 12H4" />
        </svg>
        I&apos;m lost
      </button>
      <p className="text-[12px] text-gray-600 min-h-[18px] text-center" aria-live="polite">
        {justMarked
          ? `Marked at ${at}. You can come back to it after the lecture.`
          : count > 0 ? `${count} ${count === 1 ? 'moment' : 'moments'} marked` : ''}
      </p>
    </div>
  )
}

function StopIcon() {
  return <div className="w-[22px] h-[22px] rounded-[5px] bg-white" />
}

function DashChevron({ expanded }: { expanded: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      className={`text-gray-600 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}
