'use client'

// Owns the entire live-recording lifecycle (MediaRecorder, audio graph, the
// Whisper/term-detection/translation chunk loop, session DB writes) as a
// single provider mounted once at the (app) layout level, not inside the
// Dashboard page component.
//
// This used to all live inside Dashboard itself. That meant navigating to
// any other tab (Study, Glossary, History, ...) unmounted Dashboard, which
// unmounted this logic with it, including the beforeunload-handler effect,
// whose cleanup function calls stopRecordingRef.current() on ANY unmount,
// not just a real page close. So switching tabs mid-recording silently
// ended the session (confirmed by real testing). Mounting this at the
// layout level instead means it survives route navigation the same way
// NativeTranslateProvider already does.

import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react'
import { createClient } from '@/lib/supabase'
import { capture, reportError, identify, reportWriteFailure } from '@/lib/analytics'
import { requestWakeLock, releaseWakeLock, reacquireWakeLockOnVisibility, wakeLockSupported } from '@/lib/wakeLock'
import { startTabCapture } from '@/lib/tabCapture'
import { checkRecordingLimit } from '@/lib/subscription'
import { WEB_TRIAL_RECORDING_LIMIT, checkWebTrialLimit, confirmLectureCapped, lectureCapped, trialPlatform, trialRemaining, FREE_LECTURE_MINUTES, FREE_LECTURE_WARN_MINUTES, type TrialGateResult } from '@/lib/webTrial'
import { detectDesktopPlatform, isMobileUA } from '@/lib/platform'
import { useEntitlements, fetchEntitlement, LIMITS, limitsFor } from '@/lib/entitlements'
import { useNativeTranslate } from '@/lib/useNativeTranslate'
import { extractCandidates } from '@/lib/extractTerms'
import { retryWrite } from '@/lib/retryWrite'
import { loadVocabLevels, pickLearnerWord, dropCommonAndNames } from '@/lib/vocabulary'
import { addLanguageVote, decideLanguage, extractAnyCandidates, isCoreLanguage, isPlausibleAnyTerm, shouldWaitForLanguage, splitAnySentences } from '@/lib/otherLanguages'
import { isElectronNative, getDemistNative, missingOnDeviceCapabilities, dlog, type DemistNative } from '@/lib/electronNative'
import { startNativeSession, type NativeSessionHandle } from '@/lib/nativeSession'
import { isEligibleForSummary } from '@/lib/summaryEligibility'
import { collidesWith } from '@/lib/termSimilarity'
import { isLikelyJargon, isConfidentDefinition, isInventedAcronym } from '@/lib/termQuality'
import { hiddenWords, isHidden } from '@/lib/hiddenWords'
import { classifySession, type SessionOutcome } from '@/lib/sessionOutcome'
import { SURVEY_ID, SURVEY_DONE_KEY } from '@/lib/survey'
import { LectureAudioRecorder } from '@/lib/lectureAudio'
import { autoNotes, resumeUnfinishedNotes, setRecordingProbe } from '@/lib/makeNotes'
import { runEngineCheck, engineCheckSupported } from '@/lib/engineCheck'
import { noteSubjectChoice, recordingName } from '@/lib/classNow'
import { PauseWatcher, RewindFilter } from '@/lib/videoMode'
import { useFeature } from '@/lib/useFeature'

// Why a recording ended (recording_stopped.end_reason). One value per stop
// path, so a closed tab or an expired sign-in never reads as a student
// choosing to stop. Added 2026-11-30 for the first-lecture report.
export const STOP_REASONS = ['user_stop', 'extension_stop', 'page_unload', 'auth_expired', 'mic_lost', 'share_ended', 'max_length', 'free_limit', 'native_fatal', 'source_switch'] as const
export type StopReason = typeof STOP_REASONS[number]

export type CaptureMode = 'microphone' | 'tab'

// How long into a desktop session to hold back the first term-detection call,
// so the local LLM's lazy load doesn't land on top of the first Whisper
// segments. See the warmupHoldoff comment in accumulateAndMaybeDetect.
const FIRST_DETECTION_DELAY_MS = 20_000

// The longest stop waits for the desktop engine to drain its queue before the
// review appears. See the bounded stop in stopRecording.
const NATIVE_STOP_WAIT_MS = 8_000

// At most one vocabulary card (lib/vocabulary.ts) this often: about two a
// minute in a dense lecture, enough to learn from without burying the
// transcript.
const VOCAB_CARD_GAP_MS = 30_000

// Turns a worker's internal progress label into something worth showing a
// person. The workers label themselves for the console - "translation model
// (hi)", "transcription model (accurate)" - and that was being dropped straight
// into a banner inside another sentence that also said "model", producing
// "Downloading on-device model (translation model (hi))… 99%": nested
// parentheses, the word twice, and a tier name that means nothing to a user.
export function friendlyModelName(raw: string): string {
  if (/transcription/i.test(raw)) return 'transcription'
  if (/term.?detection/i.test(raw)) return 'term detection'
  if (/translation/i.test(raw)) {
    const code = raw.match(/\(([a-z]{2})\)/i)?.[1]
    const lang = code ? LANGUAGE_NAMES[code] : null
    return lang ? `${lang} translation` : 'translation'
  }
  return raw
}

// A short, content-free code for a message from the desktop app's on-device
// engines, for analytics. The messages are our own fixed strings, but some
// carry the microphone's device name, so the text itself is never sent; an
// unrecognised message is sent with quoted parts removed.
//
// WHY. On 2026-09-29 a desktop user recorded 59 minutes and got no transcript
// at all, and nothing said why: every on-device error and notice was shown
// on screen and logged to a console, and none reached us. A 35-minute
// desktop lecture with zero terms on 22 Sep was just as invisible.
export function nativeMessageCode(message: string): { code: string; detail?: string } {
  const m = message.toLowerCase()
  if (m.includes('too quiet')) return { code: 'mic_too_quiet' }
  if (m.includes('muted at the system level')) return { code: 'mic_muted' }
  if (m.includes('no audio is reaching')) return { code: 'mic_silent' }
  if (m.includes('nothing is playing on this pc')) return { code: 'system_audio_silent' }
  if (m.includes('audio context')) return { code: 'audio_context_failed' }
  if (m.includes('barely running')) return { code: 'capture_starved' }
  if (m.includes('stopped unexpectedly')) return { code: 'engine_died' }
  if (m.includes('stopped responding')) return { code: 'engine_unresponsive' }
  if (m.includes('still busy loading')) return { code: 'engine_still_loading' }
  if (m.includes('is paused for a few minutes')) return { code: 'terms_paused' }
  return { code: 'other', detail: message.replace(/"[^"]*"/g, '""').slice(0, 120) }
}

// Approximate hardware, so on-device failures can be read against it: the
// engines are known to be paged out and stall on low-memory machines.
// navigator.deviceMemory is Chromium's coarse RAM figure (capped at 8).
export function deviceProfile(): { device_memory_gb: number | null; cpu_cores: number | null } {
  if (typeof navigator === 'undefined') return { device_memory_gb: null, cpu_cores: null }
  const mem = (navigator as { deviceMemory?: number }).deviceMemory
  return { device_memory_gb: typeof mem === 'number' ? mem : null, cpu_cores: navigator.hardwareConcurrency ?? null }
}

// Whether the Demist window was visible and focused, and the machine's rough
// size, attached to every on-device failure. Added 2026-10-20 for the open
// question behind capture_starved: four students' audio capture slowed to a
// trickle mid-lecture, and the two live hypotheses (the machine running out
// of memory, or Windows deprioritising a minimised or covered window) predict
// different values here.
function nativeFailureContext() {
  if (typeof document === 'undefined') return {}
  return { window_visible: document.visibilityState === 'visible', window_focused: document.hasFocus(), ...deviceProfile() }
}

// If a desktop session has produced no transcript this long after its engine
// was ready, something is wrong that the student can usually fix (the wrong
// or muted microphone, Windows blocking microphone access) and should be told
// now, not after an hour of recording nothing.
const NATIVE_NO_TRANSCRIPT_MS = 90_000
// Then again this often, up to three alerts in all, in case the first was missed.
const NO_TRANSCRIPT_REPEAT_MS = 5 * 60_000

// A Windows notification, for problems the student must hear about even when
// they are looking at the lecturer and not at Demist. Best effort: Electron
// allows notifications without asking, and anything else just skips it.
function desktopAlert(title: string, body: string) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission === 'denied') return
    if (Notification.permission === 'granted') new Notification(title, { body })
    else void Notification.requestPermission().then(p => { if (p === 'granted') new Notification(title, { body }) }).catch(() => {})
  } catch { /* the banner still shows */ }
}

// Whisper's duration-weighted mean segment log probability, below which a
// chunk is shown as text but not mined for terms.
//
// Scale: roughly -0.1 is a clearly-heard sentence and -1.0 is mush. OpenAI's
// own reference decoder treats -1.0 as outright decode failure.
//
// Was -0.6 until 2026-09-29, and that was wrong. Measured on real students
// (PostHog chunk_too_unclear_for_terms, 22-28 Sep): a laptop microphone in a
// lecture hall routinely scores -0.6 to -0.9, so the old floor skipped 45% of
// the chunks in a typical mic session and most new mic users finished their
// first lecture with zero terms. One recorded 19 minutes, was told the audio
// was "too unclear", and uploaded the file instead to get anything at all.
// 56 of the 74 chunks skipped that week sat between -0.6 and -1.0.
//
// Garble that survives the transcriber at -0.7 is still caught downstream:
// isLikelyJargon and isConfidentDefinition (termQuality.ts) reject the
// technical-sounding nonsense this floor was originally added for, and they
// run on every candidate regardless of this number. So the floor now marks
// actual decode failure, which is what the reference decoder says -1.0 is.
export const TRANSCRIPT_CONFIDENCE_FLOOR = -1.0

// Nudge at three hours, hard stop at four. Longer than any lecture, short
// enough that a forgotten recording is not left running all day.
const RECORDING_WARN_SECONDS = 3 * 60 * 60
const RECORDING_MAX_SECONDS = 4 * 60 * 60

export const LANGUAGE_NAMES: Record<string, string> = {
  zh: 'Mandarin',
  ar: 'Arabic',
  hi: 'Hindi',
  es: 'Spanish',
  fr: 'French',
}

export interface LiveTerm {
  id: string
  term: string
  definition: string
  translation?: string | null
  dismissing: boolean
  dbId?: string
  pinned?: boolean
}

export interface SessionTerm {
  id: string
  term: string
  definition: string
  known: boolean
}

export interface RecentSession {
  id: string
  name: string | null
  subject: string | null
  started_at: string
  ended_at: string | null
  termCount: number
  sessionNumber: number
  synopsis: string | null
  transcript: string | null
  capture_mode: string | null
  expanded: boolean
  terms?: SessionTerm[]
}

export interface Profile {
  course: string | null
  year_of_study: number | null
  support_need: string | null
  translate_to: string | null
}

export interface Stats {
  streak: number
  termsThisWeek: number
  dueFlashcards: number
}

function calculateStreak(timestamps: string[]): number {
  if (!timestamps.length) return 0
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const days = new Set(timestamps.map(t => { const d = new Date(t); d.setHours(0,0,0,0); return d.getTime() }))
  let streak = 0; let cur = today.getTime()
  while (days.has(cur)) { streak++; cur -= 86400000 }
  return streak
}

function isLatinTerm(term: string): boolean {
  return /^[\x20-\x7EÀ-ɏͰ-Ͽ\s'-]+$/.test(term)
}

// A moment the student marked with "I'm lost" (2026-10-07). As many per
// lecture as they like. atMs is time since recording started; transcriptOffset
// is how much transcript existed at that instant, so the moment can be found
// again in the saved transcript. No text is stored with the mark itself: the
// transcript is only saved where recording consent allows (persistTranscript),
// and a mark must not become a way round that.
export interface LostMark { atMs: number; transcriptOffset: number }

interface RecordingSessionValue {
  loading: boolean
  isRecording: boolean
  /** Between pressing stop and the review appearing (bounded, see NATIVE_STOP_WAIT_MS). */
  isFinishing: boolean
  elapsed: number
  liveTerms: LiveTerm[]
  setLiveTerms: React.Dispatch<React.SetStateAction<LiveTerm[]>>
  sessionGlossary: { term: string; definition: string; context?: string | null; translation?: string | null }[]
  profile: Profile | null
  setProfile: React.Dispatch<React.SetStateAction<Profile | null>>
  stats: Stats
  recentSessions: RecentSession[]
  setRecentSessions: React.Dispatch<React.SetStateAction<RecentSession[]>>
  sessionGenIds: Set<string>
  sessionFailIds: Set<string>
  sessionFailReasons: Record<string, string>
  sessionTermLoading: string | null
  recordingError: string | null
  recordingWarning: string | null
  videoPaused: boolean
  // System audio has carried nothing at all since the recording started. The
  // dashboard offers a one-tap switch to the microphone (switchToMicrophone).
  systemAudioSilent: boolean
  switchToMicrophone: () => void
  sessionSyncWarning: string | null
  modelWarning: string | null
  staleShellWarning: string | null
  wakeLockUnsupported: boolean
  captureMode: CaptureMode
  setCaptureMode: (mode: CaptureMode) => void
  capturedTabTitle: string | null
  sentences: string[]
  translatedSentences: (string | null)[]
  liveSessionId: string | null
  reviewTerms: { term: string; definition: string; dbId?: string }[] | null
  setReviewTerms: React.Dispatch<React.SetStateAction<{ term: string; definition: string; dbId?: string }[] | null>>
  sessionSummary: SessionOutcome | null
  surveyDue: boolean
  setSurveyDue: React.Dispatch<React.SetStateAction<boolean>>
  /** A short test recording found nothing: offer the sample lecture. */
  sampleDue: boolean
  setSampleDue: React.Dispatch<React.SetStateAction<boolean>>
  setSessionSummary: React.Dispatch<React.SetStateAction<SessionOutcome | null>>
  reviewSessionId: string | null
  sessionSubject: string
  setSessionSubject: (s: string) => void
  sessionSubjectRef: React.RefObject<string>
  recentSubjects: string[]
  addRecentSubject: (subject: string) => void
  paywall: string | null
  setPaywall: (p: string | null) => void
  webTrialBlocked: TrialGateResult | null
  setWebTrialBlocked: (v: TrialGateResult | null) => void
  webTrialRemaining: number | null
  // Free browser recordings stop at FREE_LECTURE_MINUTES; shown before and during.
  webLectureCapped: boolean
  // What recording in a BROWSER would mean for this person, asked from inside
  // the desktop app (where the two values above always say "no limit").
  browserLimits: () => { capped: boolean; usedUp: boolean }
  localTranslate: ReturnType<typeof useNativeTranslate>
  localTranslateUsable: () => boolean
  liveTranslateAvailable: boolean
  translationReady: boolean
  nativeModelsReady: boolean
  // An on-device transcription check is running (lib/engineCheck.ts), and
  // since when. The dashboard locks the record button while it is slow.
  engineCheckSince: number | null
  nativeModelProgress: { label: string; pct: number; downloading: boolean } | null
  nativeModelsError: string | null
  retryNativeModelPreload: () => void
  vizAnalyserRef: React.RefObject<AnalyserNode | null>
  chunkPeakRef: React.RefObject<number>
  startRecording: (mode?: CaptureMode) => Promise<void>
  stopRecording: (reason?: StopReason) => Promise<void>
  dismissTerm: (id: string) => void
  pinTerm: (id: string) => void
  markKnown: (liveTerm: LiveTerm) => Promise<void>
  maybeGenerateOnDashboard: (s: RecentSession) => Promise<void>
  retrySessionSummarize: (s: RecentSession) => void
  toggleExpandSession: (id: string) => Promise<void>
  lostMarks: LostMark[]
  markLost: () => void
}

const RecordingSessionContext = createContext<RecordingSessionValue | null>(null)

export function RecordingSessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [isRecording, setIsRecording] = useState(false)
  const [isFinishing, setIsFinishing] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [liveTerms, setLiveTerms] = useState<LiveTerm[]>([])
  const [sessionGlossary, setSessionGlossary] = useState<{ term: string; definition: string; context?: string | null; translation?: string | null }[]>([])
  const [profile, setProfile] = useState<Profile | null>(null)
  const [stats, setStats] = useState<Stats>({ streak: 0, termsThisWeek: 0, dueFlashcards: 0 })
  const [recentSessions, setRecentSessions] = useState<RecentSession[]>([])
  const [sessionGenIds, setSessionGenIds] = useState<Set<string>>(new Set())
  const [sessionFailIds, setSessionFailIds] = useState<Set<string>>(new Set())
  const [sessionFailReasons, setSessionFailReasons] = useState<Record<string, string>>({})
  const [sessionTermLoading, setSessionTermLoading] = useState<string | null>(null)
  const [recordingError, setRecordingError] = useState<string | null>(null)
  const [recordingWarning, setRecordingWarning] = useState<string | null>(null)
  // Online lectures (lib/videoMode.ts): computer sound only, and null for every
  // other recording or with the switch off, so nothing below changes for those.
  const videoModeOn = useFeature('video_mode')
  const videoModeRef = useRef(false)
  videoModeRef.current = videoModeOn
  const pauseRef = useRef<PauseWatcher | null>(null)
  const rewindRef = useRef<RewindFilter | null>(null)
  const [videoPaused, setVideoPaused] = useState(false)
  const [systemAudioSilent, setSystemAudioSilent] = useState(false)
  // "This recording has no row in your account yet." Deliberately NOT
  // recordingWarning: that slot is written by the native capture path several
  // times a second's worth of lifecycle - "Preparing on-device transcription…"
  // is set immediately after this, and onReady then clears it to null - so a
  // notice put there was overwritten and gone before anyone could read it.
  // Confirmed by driving the real app with the sessions insert blocked: the
  // recovery worked perfectly and the user was told nothing at all.
  const [sessionSyncWarning, setSessionSyncWarning] = useState<string | null>(null)
  // "Term detection could not load." Its own slot for the same reason
  // sessionSyncWarning has one: it is set when the preload settles, which is
  // usually while a recording is starting, and the capture lifecycle rewrites
  // recordingWarning twice in that window. Put here it survived exactly as long
  // as it took startNativeSession to say "Preparing on-device transcription…".
  //
  // It also has to outlive the recording. Someone on a network that blocks the
  // model host gets a perfect transcript and no term cards, and "why are there
  // no cards" is a question they will ask after they stop, not during.
  const [modelWarning, setModelWarning] = useState<string | null>(null)
  const [staleShellWarning, setStaleShellWarning] = useState<string | null>(null)

  // A desktop build older than the features the site now uses falls back to
  // the cloud for whatever it lacks. Say so, because the app claims elsewhere
  // that nothing leaves the machine, and on this build that is not true.
  useEffect(() => {
    const missing = missingOnDeviceCapabilities()
    if (!missing.length) return
    const list = missing.length === 1 ? missing[0] : missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1]
    setStaleShellWarning(`This version of the Demist app is out of date, so ${list} still runs online instead of on your computer. Update the app to keep everything on your computer.`)
    capture('stale_shell_cloud_fallback', { missing })
  }, [])
  // Whether the desktop app's bundled translation model is loaded and can
  // actually translate a sentence.
  //
  // It is the ONE model that is neither shipped in the package nor preloaded
  // ahead of time - it cannot be, because which language to fetch comes from
  // the user's profile - so on first use it downloads while a lecture is
  // already running. Nothing said so. The toggle bar's only progress line is
  // Chrome's, and Chrome's Translator is excluded in Electron, so the desktop
  // app showed an empty translation column and no explanation: reported as
  // "translation is not working" when it was working and still arriving.
  // Starts true outside Electron, where the cloud and Chrome paths report
  // their own state.
  const [translationReady, setTranslationReady] = useState<boolean>(() => !isElectronNative())
  const [wakeLockUnsupported, setWakeLockUnsupported] = useState(false)
  const [captureMode, setCaptureMode] = useState<CaptureMode>('microphone')
  const [capturedTabTitle, setCapturedTabTitle] = useState<string | null>(null)
  const [sentences, setSentences] = useState<string[]>([])
  const [liveSessionId, setLiveSessionId] = useState<string | null>(null)
  const [reviewTerms, setReviewTerms] = useState<{ term: string; definition: string; dbId?: string }[] | null>(null)
  // The session these reviewTerms came from, so SessionReview's "Review
  // these now" follow-up can deep-link into /flashcards scoped to exactly
  // this lecture's cards (the deck-filter kind:'session' machinery already
  // there for the manual filter chips - see flashcards/page.tsx).
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(null)
  // The end-of-session outcome when nothing was caught: 'empty' (detection
  // ran, the lecture had nothing) or 'failed' (it did not work). A session
  // with terms goes to SessionReview instead. See sessionOutcome.ts.
  const [sessionSummary, setSessionSummary] = useState<SessionOutcome | null>(null)
  // The one-time survey (SurveyModal) is due. The dashboard shows it only once
  // every other end-of-session sheet has closed.
  const [surveyDue, setSurveyDue] = useState(false)
  const [sampleDue, setSampleDue] = useState(false)
  const [sessionSubject, setSessionSubject] = useState<string>('')
  // The user's own last few distinct subjects (most recent first), so the
  // subject-change input can offer them as one-tap chips instead of forcing
  // a retyped exact match every time. Real usage data showed every user with
  // sessions so far has used exactly ONE subject string across all of them -
  // consistent with this friction (a freeform box defaulting to whatever was
  // typed last) suppressing genuine multi-subject use (a double major, a
  // high schooler with several classes) rather than nobody needing it.
  const [recentSubjects, setRecentSubjects] = useState<string[]>([])
  const { limits, isPro, source: planSource, org: planOrg, browserUnlimited, loaded: entitlementsLoaded } = useEntitlements()
  // Listen back (lib/lectureAudio.ts): Pro decides whether a lecture's audio
  // is recorded at all, read at the moment recording starts.
  const isProRef = useRef(isPro)
  isProRef.current = isPro
  const lectureAudioRef = useRef<LectureAudioRecorder | null>(null)
  // Notes made on the computer stop while a lecture is being recorded.
  useEffect(() => {
    setRecordingProbe(() => isActiveRef.current)
    // Notes cut off by closing the app. Late enough that opening the app and
    // pressing record straight away is never slowed by it.
    const t = setTimeout(() => { void resumeUnfinishedNotes() }, 45_000)
    return () => clearTimeout(t)
  }, [])
  // Pro lifts the browser recording cap, and entitlements load independently
  // of the dashboard's own data, so the counter must be recomputed when either
  // side changes. A ref for the value, an effect for the timing.
  const webUnlimitedRef = useRef(false)
  webUnlimitedRef.current = browserUnlimited
  const [paywall, setPaywall] = useState<string | null>(null)
  // Set when checkWebTrialLimit blocks a NEW recording (web, Windows/Mac,
  // over the lifetime cap) - a distinct thing from `paywall` above, which is
  // the Pro-plan gate. Carries the platform so TrialLimitModal can point at
  // the right download link.
  const [webTrialBlocked, setWebTrialBlocked] = useState<TrialGateResult | null>(null)
  // How many free browser recordings are left, shown as a quiet caption
  // before anyone hits the wall - null on desktop/Linux/mobile, where there
  // is no cap to show a count for at all.
  const [webTrialRemaining, setWebTrialRemaining] = useState<number | null>(null)
  const [translatedSentences, setTranslatedSentences] = useState<(string | null)[]>([])
  // Gates the record button in the desktop app until its on-device models
  // have finished loading: true immediately outside Electron, since there's
  // nothing to wait for there. Starting a native mic session before these
  // resolve doesn't crash (whisper.js/llm.js/translate.js each guard their
  // own loads), but the first minute of a lecture would be silently lost to
  // a multi-hundred-MB download instead of being transcribed.
  const [nativeModelsReady, setNativeModelsReady] = useState<boolean>(() => !isElectronNative())
  const [engineCheckSince, setEngineCheckSince] = useState<number | null>(null)
  const engineCheckRef = useRef<Promise<void> | null>(null)
  const lastEngineCheckRef = useRef(0)
  // Never during a recording: the check would sit in front of live audio on
  // the same single-threaded worker. A second caller (a second preload, a
  // focus event) waits for the check already running instead of returning at
  // once, which would unlock the button while the engine is still cold.
  const checkEngine = (reason: 'unlock' | 'return'): Promise<void> => {
    if (engineCheckRef.current) return engineCheckRef.current
    if (!engineCheckSupported() || isActiveRef.current) return Promise.resolve()
    setEngineCheckSince(Date.now())
    engineCheckRef.current = (async () => {
      try {
        const r = await runEngineCheck()
        if (r) capture('engine_check', { reason, ms: r.ms, ok: r.ok, ...nativeFailureContext() })
      } catch (err) {
        capture('engine_check', { reason, failed: true, detail: String((err as Error)?.message ?? err).slice(0, 120) })
      } finally {
        lastEngineCheckRef.current = Date.now()
        engineCheckRef.current = null
        setEngineCheckSince(null)
      }
    })()
    return engineCheckRef.current
  }
  const [nativeModelProgress, setNativeModelProgress] = useState<{ label: string; pct: number; downloading: boolean } | null>(null)
  // Which models have reported a percentage strictly between 0 and 100, i.e.
  // arrived in pieces over time. The transcription models ship inside the app
  // now and load off local disk, so calling their load a "download" told a new
  // user the app needed a connection it does not need - the exact impression
  // the certification failure was about. transformers.js emits identical events
  // for a local read and a remote fetch, and this is the one thing that tells
  // them apart without adding a flag to the worker protocol.
  const partialProgressSeenRef = useRef<Set<string>>(new Set())
  // Set only when preload genuinely fails (see runNativePreload below), not
  // merely "still in progress". Distinct from nativeModelsReady being false
  // during a normal download, so the UI can tell "still loading" apart from
  // "something actually went wrong" and offer a retry instead of a
  // perpetual, unexplained spinner.
  const [nativeModelsError, setNativeModelsError] = useState<string | null>(null)

  const profileRef = useRef<Profile | null>(null)
  const sessionSubjectRef = useRef<string>('')
  // Moves a just-committed subject to the front of recentSubjects (deduped,
  // capped at 6), so switching to a genuinely new subject makes it available
  // as a quick-pick chip immediately - not just after the next page load,
  // which would otherwise mean the FIRST time someone tries a second subject
  // is also the one time the chip row can't yet help them.
  const addRecentSubject = (subject: string) => {
    const trimmed = subject.trim()
    if (!trimmed) return
    noteSubjectChoice()   // chosen by hand, so the timetable leaves it alone
    setRecentSubjects(prev => [trimmed, ...prev.filter(s => s !== trimmed)].slice(0, 6))
  }
  const userIdRef = useRef<string | null>(null)
  const totalSessionCountRef = useRef(0)
  const webTrialExemptRef = useRef(false)
  const [webTrialExempt, setWebTrialExempt] = useState(false)
  const webLectureCapped = entitlementsLoaded && lectureCapped({ source: planSource, org: planOrg }, webTrialExempt)
  const browserLimits = () => ({
    capped: entitlementsLoaded && !webTrialExempt && (planSource === 'free' || planSource === 'trial' || !!planOrg),
    usedUp: entitlementsLoaded && !webTrialExempt && !browserUnlimited && totalSessionCountRef.current >= WEB_TRIAL_RECORDING_LIMIT,
  })
  useEffect(() => {
    if (!entitlementsLoaded) return
    setWebTrialRemaining(prev => prev === null && !browserUnlimited && !webTrialExemptRef.current
      // Still unknown until the dashboard load has counted sessions; that load
      // sets it itself, reading the ref above.
      ? prev
      : trialRemaining(totalSessionCountRef.current, webTrialExemptRef.current || browserUnlimited))
  }, [entitlementsLoaded, browserUnlimited])
  const sessionIdRef = useRef<string | null>(null)
  const isActiveRef = useRef(false)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const knownTermsRef = useRef<Set<string>>(new Set())
  const sentTermsRef = useRef<Set<string>>(new Set())  // lowercased candidate terms already sent to detect-terms this session
  // The lecture's language, from its own transcript (lectureLanguage.ts). Null
  // until there is enough text to tell; English is assumed until then.
  const lectureLangRef = useRef<string | null>(null)
  // What the transcriber called each of the last few chunks (otherLanguages.ts).
  const langVotesRef = useRef<string[]>([])
  // Text waiting until the language is known (shouldWaitForLanguage).
  const langHeldRef = useRef('')
  const langChecksRef = useRef(0)
  // Every word already in this student's glossary (lowercased -> rows). Spans
  // recordings: it is loaded on mount, grows as words are carded, and is
  // re-read from the database after each stop. It must NOT be cleared when a
  // recording starts - it once was, which quietly limited the "no word twice"
  // rule to a single lecture and let 284 repeated rows through.
  const termFrequencyRef = useRef<Map<string, number>>(new Map())
  const loadGlossaryKeys = useCallback((rows: { term: string; known: boolean | null }[]) => {
    const known = new Set<string>()
    const freq = new Map<string, number>()
    for (const t of rows) {
      const key = t.term.toLowerCase()
      if (t.known) known.add(key)
      freq.set(key, (freq.get(key) ?? 0) + 1)
    }
    knownTermsRef.current = known
    termFrequencyRef.current = freq
  }, [])
  const sessionSummarizingRef = useRef(new Set<string>())
  const transcriptRef = useRef<string>('')
  const chunkIndexRef = useRef(0)
  const startRecordingRef = useRef<(mode?: CaptureMode) => Promise<void>>(() => Promise.resolve())
  const stopRecordingRef = useRef<(reason?: StopReason) => Promise<void>>(() => Promise.resolve())
  const startingRef = useRef(false)
  // Guards against a second stop click doing the work twice while the first is
  // still draining the native session.
  const stoppingRef = useRef(false)
  const captureModeRef = useRef<CaptureMode>('microphone')
  const localTranslate = useNativeTranslate()
  // Only 'ready' counts as usable: everything else (unsupported browser,
  // still downloading Chrome's own model, or errored) falls back to cloud.
  // Each detect-terms call decides independently, so this naturally switches
  // from cloud to native the moment Chrome's model finishes downloading.
  const localTranslateUsable = () => localTranslate.status === 'ready'
  // Whether the live bilingual view has any on-device translation path at
  // all: Chrome's Translator API, or the desktop app's bundled model.
  const liveTranslateAvailable = localTranslate.supported || !!getDemistNative()
  const sentenceCountRef = useRef(0)

  const detectionBufferRef = useRef('')   // accumulated Whisper text waiting for detect-terms
  const lastDetectionTimeRef = useRef(0)  // ms timestamp of last detect-terms call
  const recentContextRef = useRef('')     // last ~60s of transcript, passed as context to detect-terms
  const cardTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>())  // live term card auto-dismiss timers, cancellable by pin
  const chunkIntervalRef = useRef(5_000)  // adaptive: 5s default, 10s during silence
  const zeroTermChunksRef = useRef(0)     // consecutive detect-terms calls with 0 terms
  // Per-session detection health, for the end-of-session summary: it is what
  // lets "this lecture had no jargon" be told apart from "detection broke"
  // (see sessionOutcome.ts). Counts only, nothing from the lecture.
  const detectionStatsRef = useRef({ ok: 0, failed: 0, lastFailure: null as string | null, lastFailureDetail: null as string | null, unclearChunks: 0, clearChunks: 0, silentChunks: 0, confBuckets: [0, 0, 0, 0], vocabCards: 0 })
  // When the last vocabulary card (lib/vocabulary.ts) was added: at most one
  // per VOCAB_CARD_GAP_MS, so a long lecture is not a stream of word cards.
  const lastVocabCardAtRef = useRef(0)
  // Detection calls still in flight. Stop waits for these (briefly) before
  // deciding what the session caught, or the final flush's terms would arrive
  // after the summary had already said there were none.
  const inflightDetectionsRef = useRef(new Set<Promise<unknown>>())
  const trackDetection = (p: Promise<unknown>) => {
    inflightDetectionsRef.current.add(p)
    p.finally(() => inflightDetectionsRef.current.delete(p))
  }
  const chunkPeakRef = useRef(0)           // max audio level seen during current chunk
  // Loudest raw sample in the current chunk, from public/level-worklet.js.
  // Preferred over chunkPeakRef, which only updates while the dashboard is on
  // screen and visible (see processChunk).
  const samplePeakRef = useRef(0)
  const levelMeterActiveRef = useRef(false)
  const webSpeechFinalRef = useRef('')     // accumulated final Web Speech results (fallback transcript)
  // Transcript autosave. The transcript used to exist ONLY in transcriptRef
  // for the whole lecture and was written once, in a setTimeout 6 seconds
  // after the user stopped. Anything that ended the page inside that window -
  // closing the laptop, quitting the app, walking out - lost the entire
  // transcript, permanently. Measured on live data: 75 of 171 sessions (44%)
  // had no transcript at all, including one where 61 terms were detected and
  // saved (terms are written incrementally as they're found, which is exactly
  // why they survived and the transcript did not).
  //
  // Eligibility is cached per session because the periodic save must apply
  // the SAME mic-mode gate as the end-of-session write - a transcript that is
  // not allowed to be stored must not be stored by the autosave either.
  const transcriptEligibleRef = useRef<boolean | null>(null)
  const lastPersistedTranscriptRef = useRef('')
  const allSessionTermsRef = useRef<{ term: string; definition: string; dbId?: string }[]>([])
  // Every term name this session has already shown, in order, used both to tell
  // the on-device model what not to find again and to reject a rephrasing of
  // something already on screen. Separate from knownTermsRef, which is the
  // user's whole history of terms marked known and is seeded from the database.
  const sessionTermNamesRef = useRef<string[]>([])
  const speechModeRef = useRef(false)     // true = Web Speech is active display source
  const webSpeechHasFiredRef = useRef(false) // true once Web Speech onresult fires
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null)
  const hasInterimRef = useRef(false)     // true when last sentence item is still interim
  const nativeInterimShowingRef = useRef(false) // true when the last sentence is an unconfirmed Whisper preview (see onInterimTranscript below)
  const audioProcessingCtxRef = useRef<AudioContext | null>(null)
  const vizAnalyserRef = useRef<AnalyserNode | null>(null)
  const processedStreamRef = useRef<MediaStream | null>(null)
  // The one MediaStreamAudioSourceNode for the mic, owned by attachAudioGraph.
  // The on-device capture worklet branches off THIS node rather than building
  // its own AudioContext - see the comment at its connect site below.
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const backgroundedDuringRecordingRef = useRef(false)
  const visibilityCleanupRef = useRef<(() => void) | null>(null)
  const webLockReleaseRef = useRef<(() => void) | null>(null)
  const nativeSessionRef = useRef<NativeSessionHandle | null>(null)
  // Bumped on every start and every stop. startNativeSession can be pending
  // for a long time (its startSession call blocks while the native worker
  // loads models), and nativeSessionRef is still null throughout, so checking
  // that ref alone cannot tell a stale in-flight attempt from a live one.
  // Comparing this counter can: if it moved while we were awaiting, this
  // attempt has been superseded and must not attach a capture graph.
  const sessionEpochRef = useRef(0)
  // See the warmupHoldoff comment in accumulateAndMaybeDetect.
  const recordingStartedAtRef = useRef(0)
  const [lostMarks, setLostMarks] = useState<LostMark[]>([])
  const lostMarksRef = useRef<LostMark[]>([])
  // Marks pressed before the session row existed (no connection at start):
  // saved on stop, once the row has been created. Same idea as terms.
  const unsavedMarksRef = useRef<LostMark[]>([])
  const firstDetectionDoneRef = useRef(false)
  const firstTranscriptLoggedRef = useRef(false)
  // Desktop engine health for this session (see nativeMessageCode).
  const nativeReadyAtRef = useRef<number | null>(null)
  const firstTranscriptMsRef = useRef<number | null>(null)
  const nativeWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // A warning that must stay up until the problem is gone: "nothing has been
  // transcribed" and "your microphone is muted". The native "too quiet" notice
  // shares the recordingWarning slot and retracts itself with '', and until
  // 2026-11-03 that retraction wiped these too: students who recorded 47-74
  // minutes with a muted microphone could look up and see no warning at all.
  const stickyWarningRef = useRef<string | null>(null)
  // How many times this session has alerted that nothing is being transcribed.
  const noTranscriptAlertsRef = useRef(0)

  // profileRef is what startRecording/stopRecording/runDetection actually read
  // (refs avoid stale closures in those callbacks); profile state fetched once
  // at mount was never re-synced here after a later Profile-page save, so a
  // user who updated support_need/translate_to/course mid-session (this
  // provider persists across navigation, see file header) had the change
  // silently ignored by the recording logic until a full app reload.
  useEffect(() => { profileRef.current = profile }, [profile])

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (e.source !== window || (e.data as Record<string, unknown>)?.source !== 'demist-ext') return
      const cmd = (e.data as Record<string, unknown>).command
      if (cmd === 'start-recording' && !isActiveRef.current) startRecordingRef.current()
      else if (cmd === 'stop-recording' && isActiveRef.current) stopRecordingRef.current('extension_stop')
      else if (cmd === 'mark-known') {
        const termId = (e.data as Record<string, unknown>).termId as string | undefined
        if (termId) {
          createClient().from('terms').update({ known: true }).eq('id', termId)
          knownTermsRef.current.add(termId)
        }
      }
    }
    window.addEventListener('message', handler)
    return () => window.removeEventListener('message', handler)
  }, [])

  // Live transcript: subscribe to new chunks for the active session via Supabase Realtime
  useEffect(() => {
    if (!liveSessionId) return
    const supabase = createClient()
    const channel = supabase
      .channel(`transcript-${liveSessionId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'transcript_chunks',
        filter: `session_id=eq.${liveSessionId}`,
      }, (payload) => {
        const text = (payload.new as { text?: string }).text
        // Skip if processChunk already added this sentence locally
        if (text) setSentences(prev => prev[prev.length - 1] === text ? prev : [...prev, text])
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [liveSessionId])

  // Autosave the transcript while recording, so the end-of-session write is
  // no longer the only chance to persist a whole lecture. Caps worst-case
  // loss at one interval instead of everything. Cheap: one UPDATE, skipped
  // entirely when the text has not changed or the session is not eligible to
  // store a transcript at all.
  useEffect(() => {
    const id = setInterval(() => {
      if (!isActiveRef.current) return
      persistTranscript(sessionIdRef.current)
    }, 20_000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Stop Web Speech and the recording session cleanly if the user closes the
  // tab/app mid-recording. Mounted once here (not per-page), so this only
  // fires on a real app close, not on in-app route navigation.
  useEffect(() => {
    const handleUnload = () => {
      if (!isActiveRef.current) return
      try { recognitionRef.current?.stop() } catch { /* ignore */ }
      // Best effort only. The browser will usually kill an in-flight request
      // here, which is precisely why the interval above exists rather than
      // this being the safety net.
      persistTranscript(sessionIdRef.current)
      stopRecordingRef.current('page_unload')
    }
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      handleUnload()
    }
  }, [])

  // Loads every required on-device model, retrying each once on failure (a
  // dropped connection to Hugging Face's CDN is confirmed to happen in
  // practice; the desktop-side caches evict a failed load instead of pinning
  // a permanently rejected promise, so retrying here actually attempts the
  // download again rather than replaying the same failure). Called from the
  // mount effect below, and again from retryNativeModelPreload if it fails.
  //
  // Previously used Promise.allSettled(...).then(() => setNativeModelsReady(true))
  // unconditionally - allSettled resolves once every promise has *settled*,
  // fulfilled or rejected, so a genuine download failure (even after both
  // retries) still flipped nativeModelsReady to true, silently unblocking
  // the record button. Confirmed by real usage, twice: recording started
  // normally, but the actual model load then happened lazily on first real
  // use, deep into the session - which looks exactly like "it takes minutes
  // to start working" but is really a failed one-time setup masquerading as
  // success. Now only claims readiness if every task genuinely succeeded.
  // translateLang may be a promise: transcription and term detection need
  // nothing from the user's profile, so they start immediately on mount
  // rather than waiting on a Supabase auth call plus seven queries first.
  // Translation joins as soon as the profile resolves.
  const runNativePreload = (
    native: DemistNative,
    translateLang?: string | null | Promise<string | null | undefined>,
  ) => {
    setNativeModelsError(null)
    // Cleared per attempt, so a retry that succeeds takes the notice away.
    setModelWarning(null)
    // Lock the record button for the duration of THIS preload, not just the
    // one that happens at mount.
    //
    // nativeModelsReady only ever moved false -> true, and only its initial
    // value locked anything, so once it had flipped true nothing could take it
    // back. Changing the transcription tier in Settings writes the new tier
    // and returns (see setTranscribeTier in desktop/native/whisper.js - it
    // writes a JSON file, it does not load anything), which left the dashboard
    // claiming to be ready while the model for the newly chosen tier had never
    // been downloaded on this device. Pressing record then started a session
    // whose first act was a multi-hundred-megabyte download, with the
    // recording already running and every word said during it lost.
    // The Settings screen now re-runs this preload after a tier change, and
    // this line is what makes that re-run actually gate anything.
    setNativeModelsReady(false)
    // Three attempts with a growing pause between them, not two back to back.
    // The transcription model is a multi-gigabyte download; retrying it
    // instantly after a transient network failure just fails again on the same
    // bad second, which is how Store certification saw "Couldn't load the
    // transcription model" on a machine that had a working connection.
    const withRetry = <T,>(fn: () => Promise<T>, attemptsLeft = 3, waitMs = 2000): Promise<T> =>
      fn().catch(err => {
        if (attemptsLeft <= 1) return Promise.reject(err)
        console.warn(`[demist] model load failed, retrying in ${waitMs}ms (${attemptsLeft - 1} left):`, err?.message ?? err)
        return new Promise<T>(resolve =>
          setTimeout(() => resolve(withRetry(fn, attemptsLeft - 1, waitMs * 3)), waitMs))
      })

    // All three load CONCURRENTLY, and the record button stays locked until
    // every one of them is resident. Nothing should still be loading once a
    // lecture is under way.
    //
    // This was briefly sequential, for a real reason that no longer applies.
    // Loading all three at once used to mean ~3.4GB of models arriving while
    // the LLM also allocated a 131072-token KV cache, which put the process
    // at 16.6GB committed against 4.4GB resident: the machine paged, and the
    // transcribe worker could not answer even a control message for 30-70s.
    // Serialising it hid that. The actual fix was capping the KV cache and
    // quantising Whisper (see desktop/native/llm.js and whisper.js), which
    // took the total to ~4.2GB, and ~2.8GB on a small machine. With the
    // memory pressure gone, serialising only costs time: measured 3.8s for
    // transcription, then the LLM until 13.0s, then translation to 14.5s,
    // when the three could have overlapped and finished with the slowest.
    //
    // Only Whisper is a hard requirement: if term detection or translation
    // genuinely fail after retries, recording is released anyway with a
    // warning, because refusing to record at all over a missing term-detection
    // model is a far worse outcome than a lecture with no term cards.
    const tPre = Date.now()
    dlog('[demist] preload: starting transcription, term detection and translation together')
    const degraded: string[] = []

    const whisperTask = withRetry(() => native.preloadWhisper()).then(() => {
      dlog(`[demist] preload: transcription model ready in ${Date.now() - tPre} ms`)
    })
    const termsTask = withRetry(() => native.preloadTermDetection()).then(() => {
      termDetectionReadyRef.current = true
      dlog(`[demist] preload: term detection model ready at ${Date.now() - tPre} ms`)
    }).catch((err) => {
      console.error('[demist] preload failed for term detection model:', err)
      degraded.push('term detection')
    })
    const translationTask = Promise.resolve(translateLang).then((lang) => {
      // Nothing to prepare, so nothing to wait for: without this the "preparing
      // translation" note would sit there forever for users who have no
      // translation language set at all.
      if (!lang) { setTranslationReady(true); return }
      return withRetry(() => native.preloadTranslation(lang)).then(() => {
        setTranslationReady(true)
        dlog(`[demist] preload: translation model ready at ${Date.now() - tPre} ms`)
      })
    }).catch((err) => {
      console.error('[demist] preload failed for translation model:', err)
      degraded.push('translation')
    })

    ;(async () => {
      try {
        await whisperTask
      } catch (err) {
        console.error('[demist] preload failed for transcription model:', err)
        // Carry the REASON into the message the user sees. Store certification
        // failed with our own generic "Check your connection and try again."
        // quoted back at us, on a machine that had a working connection - so
        // the report told us the symptom and nothing about the cause, and no
        // amount of re-reading the code could recover it. Whatever fails next,
        // the screenshot will say why.
        const reason = (err as Error)?.message?.trim()
        setNativeModelsError(reason
          ? `Couldn't get transcription ready: ${reason.slice(0, 200)}`
          : "Couldn't get transcription ready. Check your connection and try again.")
        setNativeModelProgress(null)
        return
      }
      dlog(`[demist] preload: transcription ready after ${Date.now() - tPre} ms`)

      // Wait for term detection and translation too before unlocking the
      // record button, even though neither is needed until seconds into a
      // session. This used to unlock as soon as transcription alone was
      // ready specifically to avoid an earlier regression (term detection, a
      // ~2GB llama model, measured 14s behind transcription) - but a session
      // starting while a model is still mid-download deep in the background,
      // with no visible reason recording won't start, read as broken rather
      // than "in progress". The fix is not to skip the wait, it's to show it:
      // nativeModelProgress already reports whichever model is currently
      // downloading (see the modelProgress handler below, now un-gated to
      // all three), so the panel can say exactly what it's waiting for
      // instead of the button simply staying disabled with no explanation.
      //
      // termsTask and translationTask never actually REJECT here even on a
      // genuine failure after retries - each catches its own error above and
      // pushes onto `degraded` instead - so Promise.all below cannot hang
      // forever on an unreachable Hugging Face endpoint; it resolves once
      // every task has either succeeded or given up, and a permanent failure
      // still degrades gracefully rather than locking recording out entirely.
      await Promise.all([termsTask, translationTask])
      // One real transcription before unlocking, so the first lecture does not
      // pay the model's warm-up while the student watches an empty screen.
      // Bounded: past a minute the button unlocks into the dashboard's
      // "Record anyway" state rather than leaving a student with no way in.
      await Promise.race([checkEngine('unlock'), new Promise(r => setTimeout(r, 60_000))])
      dlog(`[demist] preload: ALL models ready after ${Date.now() - tPre} ms - record button unlocked`)
      setNativeModelsReady(true)
      setNativeModelProgress(null)
      if (degraded.length) {
        setModelWarning(`Couldn't get ${degraded.join(' and ')} ready. Recording and transcription work normally; you just won't get ${degraded.includes('term detection') ? 'term cards' : 'translations'}.`)
      }
    })()
  }

  // Whether preloadTermDetection actually succeeded. Gates the first-detection
  // holdoff below: if the model is already resident there is no lazy load to
  // stagger, and delaying term cards would be pure cost.
  const termDetectionReadyRef = useRef(false)

  const retryNativeModelPreload = () => {
    const native = getDemistNative()
    if (native) runNativePreload(native, profileRef.current?.translate_to)
  }

  useEffect(() => {
    const supabase = createClient()
    // Kick the on-device models off BEFORE any network work. Whisper and the
    // term-detection LLM need nothing from the user's profile, and the model
    // loads are measured in seconds, so waiting on an auth call plus seven
    // Supabase queries first was dead time added straight to how long the
    // record button stays locked. The translation model does need the
    // profile's language, so it is handed a promise resolved further down.
    let resolveTranslateLang: (v: string | null | undefined) => void = () => {}
    const translateLangPromise = new Promise<string | null | undefined>((res) => { resolveTranslateLang = res })
    const nativeAtMount = getDemistNative()
    if (nativeAtMount) {
      nativeAtMount.onEvent((msg) => {
        if (msg.event === 'modelsUnloaded') {
          console.error(`[demist] the ${msg.payload.role ?? 'native'} worker restarted; reloading its on-device models`)
          // How it died is what tells a memory crash (the OS killing it) from
          // a native bug, and nothing reported it until 2026-10-20: two 8GB
          // laptops logged ~240 failed detections each and only "worker
          // exited unexpectedly" ever reached us.
          capture('native_worker_exited', {
            role: msg.payload.role ?? null, exit_code: msg.payload.code ?? null, signal: msg.payload.signal ?? null,
            paused_ms: msg.payload.pausedForMs ?? 0, recording: isActiveRef.current, ...nativeFailureContext(),
          })
          // All three roles, not just 'transcribe': every one of them now
          // gates the record button (see runNativePreload), so a respawned
          // 'terms' or 'translate' worker has to re-lock and re-preload the
          // same as a respawned 'transcribe' one, or the button would sit
          // unlocked while that worker's model quietly reloads on first real
          // use mid-session. Re-running the full preload here is cheap for
          // the two roles that DIDN'T die - each worker caches its own loaded
          // model in its own process's module state (see whisper.js's
          // transcribersByTier, llm.js's loadingPromise, translate.js's
          // translators map), so only the actually-dead worker's model does
          // real work; the other two resolve immediately.
          if (msg.payload.role && ['transcribe', 'terms', 'translate'].includes(msg.payload.role) && !isActiveRef.current) {
            setNativeModelsReady(false)
            const n = getDemistNative()
            if (n) runNativePreload(n, profileRef.current?.translate_to)
          }
          return
        }
        if (msg.event !== 'modelProgress') return
        const { label, pct } = msg.payload
        if (label === undefined || pct === undefined) return
        // Any of the three gating models still downloading means recording
        // cannot genuinely start yet, whoever kicked that download off. The
        // banner alone was never a gate - it is rendered on the idle screen
        // while the record button reads a separate flag - so a download this
        // provider did not itself kick off (a tier change, a respawned
        // worker reloading, a retry) could show progress next to a
        // perfectly clickable mic button. Belt and braces alongside the
        // setNativeModelsReady(false) in runNativePreload and the
        // modelsUnloaded handler above: this one holds even for a download
        // neither of those triggered. All three labels are included now that
        // all three gate the button (see runNativePreload) - previously only
        // transcription did, and this stayed transcription-only to match; a
        // stale mismatch would have shown a clickable button while a term
        // detection or translation download was genuinely in flight.
        if (pct < 100 && /transcription|term.?detection|translation/i.test(label) && !isActiveRef.current) {
          setNativeModelsReady(false)
        }
        if (pct > 0 && pct < 100) partialProgressSeenRef.current.add(label)
        setNativeModelProgress(pct >= 100
          ? null
          : { label, pct, downloading: partialProgressSeenRef.current.has(label) })
      })
      runNativePreload(nativeAtMount, translateLangPromise)
    }
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      const user = session?.user
      if (!user) {
        // Nothing else will resolve it, and the preload above waits on it
        // before it can report every model ready.
        resolveTranslateLang(null)
        return
      }
      userIdRef.current = user.id
      identify(user.id); capture('dashboard_viewed')
      // The survey also comes up on a dashboard visit, not only after a
      // recording: as of 2026-09-29 it had been shown to nobody, because the
      // 14 people eligible (3+ lectures) had mostly stopped recording, and the
      // comped Pro users among them need to be asked before 19 Oct. Checked
      // after a short pause so it never lands on top of the page loading.
      setTimeout(() => { void surveyEligible().then(ok => { if (ok) setSurveyDue(true) }) }, 2500)

      const now = new Date()
      const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()
      // Resolved here, not read from useEntitlements' `limits`: this runs on
      // mount, before the hook has loaded, when `limits` is still the free
      // default, so Pro users' recent lectures were cut to 7 days as well.
      const mountHistoryDays = limitsFor((await fetchEntitlement(supabase, user.id)).plan, user.created_at ?? null).historyDays

      const [
        { data: prof },
        { data: allTerms },
        { data: sessionDays },
        { count: dueReviewCount },
        { count: newCardCount },
        { data: sessionsRaw },
        { count: totalCount },
      ] = await Promise.all([
        supabase.from('profiles').select('course, year_of_study, support_need, translate_to, web_trial_exempt').eq('id', user.id).maybeSingle(),
        supabase.from('terms').select('term, known, created_at').eq('user_id', user.id),
        supabase.from('sessions').select('started_at').eq('user_id', user.id).order('started_at', { ascending: false }),
        supabase.from('terms').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('known', false).gt('sm2_review_count', 0).lte('sm2_due_at', now.toISOString()),
        supabase.from('terms').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('known', false).eq('sm2_review_count', 0),
        // Bounded by the plan's history window, not just "the newest 5".
        // Without this the dashboard was a hole straight through the history
        // paywall: it took the 5 most recent sessions regardless of age, and
        // 48 of 55 active users have fewer than 5 sessions in total, so for
        // almost everyone the entire archive stayed visible here no matter
        // what History was allowed to show.
        (mountHistoryDays == null
          ? supabase.from('sessions').select('id, name, subject, started_at, ended_at, synopsis, transcript, capture_mode').eq('user_id', user.id).order('started_at', { ascending: false }).limit(5)
          : supabase.from('sessions').select('id, name, subject, started_at, ended_at, synopsis, transcript, capture_mode').eq('user_id', user.id).gte('started_at', new Date(Date.now() - mountHistoryDays * 86400000).toISOString()).order('started_at', { ascending: false }).limit(5)),
        supabase.from('sessions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).or('source.is.null,source.neq.shared_copy'),
      ])
      totalSessionCountRef.current = totalCount ?? 0
      // Same rule the gate itself applies (trialRemaining in webTrial.ts),
      // reusing the totalCount already fetched rather than a second round
      // trip. This used to be an inline copy of the rule and drifted from it
      // three ways: it ignored web_trial_exempt, it hid on mobile even after
      // mobile was capped, and it was never recomputed after a recording, so
      // it still read "3 left" once you had used one.
      webTrialExemptRef.current = !!(prof as { web_trial_exempt?: boolean } | null)?.web_trial_exempt
      setWebTrialExempt(webTrialExemptRef.current)
      setWebTrialRemaining(trialRemaining(totalCount ?? 0, webTrialExemptRef.current || webUnlimitedRef.current))

      profileRef.current = prof as Profile
      setProfile(prof as Profile)
      if ((prof as Profile)?.translate_to) localTranslate.start((prof as Profile).translate_to as string)

      // Warm the desktop app's on-device models as soon as the app opens,
      // not on first use mid-recording: this mounts once at the layout
      // level (see file header), so it fires well before anyone reaches
      // for the record button, not per-page-navigation. Fire-and-forget,
      // in the background; a session that starts before these resolve just
      // waits on the same in-flight load these calls kick off (see the
      // loadingPromise/translators-map guards in native/llm.js and
      // native/translate.js).
      resolveTranslateLang((prof as Profile)?.translate_to)

      loadGlossaryKeys(allTerms ?? [])

      const termsThisWeek = (allTerms ?? []).filter(t => t.created_at >= weekAgo).length
      const streak = calculateStreak((sessionDays ?? []).map(s => s.started_at))
      const dueFlashcards = (dueReviewCount ?? 0) + Math.min(15, newCardCount ?? 0)
      setStats({ streak, termsThisWeek, dueFlashcards })

      if (sessionsRaw?.length) {
        const ids = sessionsRaw.map(s => s.id)
        const { data: termRows } = await supabase.from('terms').select('session_id').in('session_id', ids)
        const countMap: Record<string, number> = {}
        for (const r of termRows ?? []) countMap[r.session_id] = (countMap[r.session_id] ?? 0) + 1
        const tc = totalSessionCountRef.current
        setRecentSessions(sessionsRaw.map((s, i) => ({ id: s.id, name: (s as { name?: string | null }).name ?? null, subject: (s as { subject?: string | null }).subject ?? null, started_at: s.started_at, ended_at: s.ended_at, termCount: countMap[s.id] ?? 0, sessionNumber: tc - i, synopsis: (s as { synopsis?: string | null }).synopsis ?? null, transcript: (s as { transcript?: string | null }).transcript ?? null, capture_mode: (s as { capture_mode?: string | null }).capture_mode ?? null, expanded: false })))
        const recentSubjectsArr = [...new Set(sessionsRaw.map((s: { subject?: string | null }) => s.subject).filter(Boolean))].slice(0, 6) as string[]
        setRecentSubjects(recentSubjectsArr)
        if (!sessionSubjectRef.current) {
          const defaultSubject = recentSubjectsArr[0] || (prof as Profile)?.course || ''
          sessionSubjectRef.current = defaultSubject
          setSessionSubject(defaultSubject)
        }
      }

      if (!sessionsRaw?.length && !sessionSubjectRef.current) {
        const defaultSubject = (prof as Profile)?.course || ''
        sessionSubjectRef.current = defaultSubject
        setSessionSubject(defaultSubject)
      }

      setLoading(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Shared: detect terms, save to DB, update UI ──────────────────────────────

  // The term itself is lecture content. On the cloud path it has already been
  // sent to detect-terms, so reporting it back adds no exposure and makes the
  // filter debuggable. In the desktop app it has never left the machine, and
  // the app tells the user exactly that, so only the SHAPE goes - enough to
  // tune the gate, nothing anyone said.
  const captureRejectedTerm = (term: string, reason: string) => {
    const native = isElectronNative()
    capture('term_rejected_low_quality', {
      reason,
      native,
      chars: term.length,
      words: term.trim().split(/\s+/).length,
      ...(native ? {} : { term: term.slice(0, 60) }),
    })
  }

  const runDetection = async (transcript: string, sessionId: string | null, token: string, context = '') => {
    const supabase = createClient()
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const native = getDemistNative()

    let terms: { term: string; definition: string; context?: string; translation?: string }[]

    if (native) {
      // Fully on-device, no cloud call. Desktop 1.0.7+ is candidates-first:
      // the same rule-based extractor as the web picks candidates here, and
      // the local model only judges and defines those. A window with no
      // candidates (most of a lecture) never reaches the model. Measured
      // 2026-10-20: the older path below took 20-86s per window on a laptop
      // without a graphics card, so on 8GB machines calls piled up and timed
      // out and students got no cards at all.
      try {
        if (native.defineCandidates) {
          const candidates = transcript.split(/(?<=[.!?])\s+/).filter(x => x.trim())
            // Desktop transcription is English-only (whisper .en models).
            .flatMap(x => extractCandidates(x, knownTermsRef.current, sentTermsRef.current, 'en'))
          if (sentTermsRef.current.size > 500) sentTermsRef.current = new Set(Array.from(sentTermsRef.current).slice(-500))
          if (!candidates.length) {
            detectionStatsRef.current.ok++
            return
          }
          const subject = sessionSubjectRef.current || profileRef.current?.course || null
          const year = profileRef.current?.year_of_study ?? null
          const levels = await loadVocabLevels()
          const forModel = levels ? dropCommonAndNames(candidates, levels) : candidates
          terms = forModel.length
            ? await native.defineCandidates(forModel, subject, year, sessionTermNamesRef.current.slice(-40))
            : []
          // English learners: when the model kept nothing, the least common
          // real word in the window instead (see lib/vocabulary.ts for why).
          if (
            !terms.length &&
            profileRef.current?.support_need === 'language' &&
            Date.now() - lastVocabCardAtRef.current >= VOCAB_CARD_GAP_MS
          ) {
            const pick = levels && pickLearnerWord(candidates, levels)
            if (pick) {
              lastVocabCardAtRef.current = Date.now()
              const definition = await native.explain(pick.term, subject, year).catch(() => null)
              if (definition) {
                terms = [{ term: pick.term, definition, context: pick.sentence }]
                detectionStatsRef.current.vocabCards++
              }
            }
          }
        } else terms = await native.detectTerms(
          transcript,
          context,
          sessionSubjectRef.current || profileRef.current?.course || null,
          profileRef.current?.year_of_study ?? null,
          // What this session has already carded. Detection windows overlap on
          // purpose, so without telling the model what it has covered it keeps
          // re-finding the same concept under a slightly different name, which
          // no string-equality dedupe downstream can catch. The cloud path has
          // always sent known_terms; this is the on-device equivalent.
          sessionTermNamesRef.current.slice(-40),
        )
      } catch (e) {
        // Previously unguarded: a failure here (e.g. the local model
        // producing output that doesn't parse against its JSON grammar)
        // was an unhandled rejection, no console output, no visible
        // warning, term detection just silently produced nothing for the
        // rest of the session with no way to tell that apart from "nothing
        // worth flagging was said."
        console.error('native detectTerms error:', e)
        detectionStatsRef.current.failed++
        const pausedMsg = String((e as Error)?.message ?? '')
        if (pausedMsg.includes('is paused for a few minutes')) {
          // desktop main.js's crash-loop guard: a calm, true message, and its
          // own label so it is not counted as a fresh native error.
          detectionStatsRef.current.lastFailure = 'terms_paused'
          setRecordingWarning(pausedMsg.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, ''))
          return
        }
        detectionStatsRef.current.lastFailure = 'native_error'
        // The label alone could not explain a 2026-10 case: 308 detection
        // runs and 112 native errors on a 16-core machine, zero terms, and no
        // way to see why. Keep the error text, scrubbed of anything quoted
        // (which is where lecture text could appear) and capped.
        detectionStatsRef.current.lastFailureDetail = String((e as Error)?.message ?? e)
          .replace(/"[^"]*"|'[^']*'/g, '""').replace(/\s+/g, ' ').slice(0, 120)
        setRecordingWarning('Term detection hit an error on that segment. Recording continues normally.')
        return
      }
    } else {
      // Client-side candidate extraction: only isolated terms + one sentence each
      // leave the device, never full transcript windows.
      // Re-checked every tenth batch rather than once: the first minute of a
      // lecture is often greetings or a different language from the rest.
      // Every batch while it is one of the less certain languages, so a wrong
      // call is undone as soon as the text reads as English.
      if (!lectureLangRef.current || !isCoreLanguage(lectureLangRef.current) || ++langChecksRef.current % 10 === 0) {
        const detected = decideLanguage(`${currentTranscriptText()} ${transcript}`.slice(-3000), langVotesRef.current)
        if (detected && detected !== lectureLangRef.current) {
          lectureLangRef.current = detected
          if (detected !== 'en') capture('lecture_language_detected', { lang: detected })
        }
      }
      if (!lectureLangRef.current && shouldWaitForLanguage(langVotesRef.current)) {
        langHeldRef.current = `${langHeldRef.current} ${transcript}`.trim()
        detectionStatsRef.current.ok++
        return
      }
      if (langHeldRef.current) {
        transcript = `${langHeldRef.current} ${transcript}`
        langHeldRef.current = ''
      }
      const lectureLang = lectureLangRef.current ?? 'en'
      const candidates = isCoreLanguage(lectureLang)
        ? transcript.split(/(?<=[.!?])\s+/).filter(s => s.trim()).flatMap(s => extractCandidates(s, knownTermsRef.current, sentTermsRef.current, lectureLang))
        : splitAnySentences(transcript).flatMap(s => extractAnyCandidates(s, knownTermsRef.current, sentTermsRef.current, lectureLang))
      if (sentTermsRef.current.size > 500) {
        sentTermsRef.current = new Set(Array.from(sentTermsRef.current).slice(-500))
      }
      if (candidates.length === 0) {
        // Detection ran and there was simply nothing new to ask about.
        detectionStatsRef.current.ok++
        return   // nothing new, skip the network call entirely
      }

      // Cloud translation fallback: only ask the server to translate definitions
      // when on-device translation isn't usable (unsupported browser, still
      // downloading, or errored); otherwise the on-device model handles it, so
      // nothing extra leaves the device.
      const cloudTargetLangName = (profileRef.current?.translate_to && !localTranslateUsable())
        ? LANGUAGE_NAMES[profileRef.current.translate_to]
        : undefined

      let dtRes: Response
      try {
        dtRes = await fetch(`${base}/functions/v1/detect-terms`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidates,
          context,
          subject: sessionSubjectRef.current || profileRef.current?.course || 'general',
          year: profileRef.current?.year_of_study ?? 1,
          known_terms: Array.from(knownTermsRef.current),
          target_lang_name: cloudTargetLangName,
          lecture_language: lectureLang,
        }),
        })
      } catch (e) {
        // A network failure used to escape as a rejected promise that the
        // caller logged and nothing else noticed.
        detectionStatsRef.current.failed++
        detectionStatsRef.current.lastFailure = 'network'
        throw e
      }
      if (!dtRes.ok) {
        detectionStatsRef.current.failed++
        detectionStatsRef.current.lastFailure = `http_${dtRes.status}`
        if (dtRes.status === 429) {
          setRecordingWarning('Term detection rate limit reached for this hour. Recording and transcription continue normally.')
        } else if (dtRes.status === 401) {
          setRecordingError('Session expired. Sign in again to continue recording.')
          stopRecordingRef.current('auth_expired')
        } else {
          // Anything else means the definition service is down, not that the
          // lecture is jargon-free. Without this branch the failure is
          // invisible: no cards appear and the recording looks like it is
          // working, which is exactly how a 25-day outage went unreported.
          // A warning, not an error - the transcript is still being captured
          // and saved, so stopping the recording would destroy more than it
          // protects.
          setRecordingWarning("Can't reach the definition service, so no term cards will appear. Your recording and transcript are still being saved.")
        }
        return
      }
      const detected = await dtRes.json()
      terms = detected?.terms ?? []
    }
    detectionStatsRef.current.ok++

    // Adaptive chunking: after 3 consecutive empty detections, slow the chunk
    // loop to 10s to halve API calls during silence. Reset to 5s on any hit.
    if (!terms.length) {
      zeroTermChunksRef.current++
      if (zeroTermChunksRef.current >= 3 && chunkIntervalRef.current !== 10_000) {
        chunkIntervalRef.current = 10_000
        dlog('[demist] 3 empty detections: chunk interval expanded to 10s')
      }
      return
    }
    if (chunkIntervalRef.current !== 5_000) {
      dlog('[demist] terms detected: chunk interval reset to 5s')
    }
    zeroTermChunksRef.current = 0
    chunkIntervalRef.current = 5_000

    const hidden = hiddenWords(userIdRef.current)
    const otherLanguage = !native && !!lectureLangRef.current && !isCoreLanguage(lectureLangRef.current)
    const filtered = terms.filter(t => {
      // Defensive: a malformed entry here (missing term/definition) used to
      // throw inside this filter, and the caller's blanket promise .catch()
      // swallowed it with no console output, so term detection went silently
      // dark for that window with no way to tell apart from "nothing found".
      if (!t?.term || !t?.definition) return false
      const key = t.term.toLowerCase()
      if (otherLanguage ? !isPlausibleAnyTerm(t.term) : !isLatinTerm(t.term)) return false
      // The student deleted this word before; it stays gone.
      if (isHidden(hidden, t.term)) {
        captureRejectedTerm(t.term, 'deleted_before')
        return false
      }
      // Precision gate, covering BOTH detection paths because they converge
      // here. An audit of all 692 production terms on 2026-09-20 found about
      // one in seven worth keeping: "toothpaste", "toilet", "puppy", "party"
      // and "Tutankhamen" were all live flashcards, alongside fragments like
      // "sy" and "sis". Both prompts already tell the model to drop non-terms
      // and neither model obeys, so the judgement cannot live in the prompt.
      if (!otherLanguage && !isLikelyJargon(t.term)) {
        dlog(`[demist] dropped "${t.term}": not subject jargon`)
        captureRejectedTerm(t.term, 'not_jargon')
        return false
      }
      // Separate failure from the one above: the term looked fine but the
      // model plainly did not know it. Whisper mis-hears technical vocabulary
      // into technical-SOUNDING nonsense ("Patriarchs" for Purkinje, "S-mode"
      // for SA node), which every is-this-jargon test passes by construction.
      // When the model half-recognises the garble it hedges, and the hedge is
      // detectable without paying for another model call.
      // The transcript window and its context are passed so a definition that
      // is just a quote from the lecture is caught (isCopiedFromSource).
      if (!isConfidentDefinition(t.term, t.definition, `${context} ${transcript}`)) {
        dlog(`[demist] dropped "${t.term}": model was not confident in the definition`)
        captureRejectedTerm(t.term, 'unconfident_definition')
        return false
      }
      // The on-device model expands abbreviations it has never met into
      // organisations that do not exist. Only an issue on the desktop app.
      if (isElectronNative() && isInventedAcronym(t.term, t.definition, `${context} ${transcript}`)) {
        dlog(`[demist] dropped "${t.term}": made-up abbreviation`)
        captureRejectedTerm(t.term, 'invented_acronym')
        return false
      }
      if (knownTermsRef.current.has(key)) return false
      // Already in this student's glossary: no second card or row (2026-11-30).
      // The old cap of 3 left 254 repeated rows across 19 students (6% of all
      // terms), and the most active student spent a morning deleting 228
      // words. Flashcards already bring a word back for revision.
      if ((termFrequencyRef.current.get(key) ?? 0) >= 1) return false
      // Exact-key checks above cannot see "proton motive" and "proton motive
      // force", or "chemiosmosis" and the transcriber's "chemisomosis", as the
      // one concept they are. Both pairs were produced by a single real test
      // recording and both became separate flashcards.
      const clash = collidesWith(t.term, sessionTermNamesRef.current)
      if (clash) {
        dlog(`[demist] dropped "${t.term}": same concept as "${clash}", already carded this session`)
        return false
      }
      // Within THIS batch too, not only against earlier ones: one response can
      // name the same thing twice.
      sessionTermNamesRef.current.push(t.term)
      return true
    })
    if (!filtered.length) return

    for (const t of filtered) {
      termFrequencyRef.current.set(t.term.toLowerCase(), (termFrequencyRef.current.get(t.term.toLowerCase()) ?? 0) + 1)
      knownTermsRef.current.add(t.term.toLowerCase())
    }

    // Cards render immediately; translations patch in whenever they resolve.
    // Preference order: Chrome's on-device Translator, then the desktop
    // app's bundled model, then (browser/PWA only, never in the desktop
    // app) the translation detect-terms already did server-side.
    if (profileRef.current?.translate_to) {
      const targetLang = profileRef.current.translate_to
      for (const t of filtered) {
        const applyTranslation = (translated: string) => {
          if (!translated) return
          setSessionGlossary(prev => prev.map(g => (g.term === t.term && g.definition === t.definition) ? { ...g, translation: translated } : g))
          setLiveTerms(prev => prev.map(lt => lt.term === t.term ? { ...lt, translation: translated } : lt))
        }
        if (localTranslateUsable()) {
          localTranslate.translate(t.definition).then(applyTranslation)
        } else if (native) {
          native.translate(t.definition, targetLang).then(applyTranslation)
        } else if (t.translation) {
          applyTranslation(t.translation)
        }
      }
    }

    // Optimistic UI: show the card and glossary entry immediately, before the
    // DB insert round-trip. dbId arriving later confirms the save.
    setSessionGlossary(prev => [...filtered.map(t => ({ term: t.term, definition: t.definition, context: t.context ?? null, translation: null })), ...prev])
    const incoming: LiveTerm[] = filtered.slice(0, 1).map(t => ({
      id: `${Date.now()}-${Math.random()}`,
      term: t.term,
      definition: t.definition,
      translation: null,
      dismissing: false,
    }))
    setLiveTerms(prev => [...prev, ...incoming].slice(-3))
    incoming.forEach(({ id, term }) => {
      // Count, not content. A detected term is a word from the user's lecture,
      // and the desktop app tells them their lecture stays on the machine -
      // shipping it to a third-party analytics provider is exactly the leak
      // the 2026-07 privacy audit went looking for. No analytical loss: every
      // term is already in the `terms` table, which IS disclosed as syncing to
      // the user's own account, so any question about which terms were shown
      // is answered better in Postgres than in PostHog.
      capture('term_card_shown', { chars: term.length })
      scheduleCardDismiss(id, term)
    })

    // No session row yet (the insert failed and we are recording anyway). Keep
    // the cards and the glossary on screen and remember the terms; stopRecording
    // creates the row and writes them all in one go. Falling through to the
    // insert here would fail and then ROLL BACK the very cards the user is
    // reading, which is the worst of both.
    if (!sessionId) {
      for (const t of filtered) allSessionTermsRef.current.push({ term: t.term, definition: t.definition })
      return
    }

    const { data: saved, error: saveErr } = await supabase
      .from('terms')
      .insert(filtered.map(t => ({
        user_id: userIdRef.current,
        session_id: sessionId,
        term: t.term,
        definition: t.definition,
        context: t.context ?? null,
        subject: sessionSubjectRef.current || profileRef.current?.course,
      })))
      .select('id, term, definition')

    if (saveErr || !saved?.length) {
      // Roll back the optimistic glossary entries and dismiss the card quietly
      console.error('term save failed:', saveErr)
      const failedKeys = new Set(filtered.map(t => t.term.toLowerCase()))
      setSessionGlossary(prev => {
        const next = [...prev]
        for (const key of failedKeys) {
          const i = next.findIndex(g => g.term.toLowerCase() === key)
          if (i !== -1) next.splice(i, 1)
        }
        return next
      })
      incoming.forEach(({ id }) => dismissTerm(id))
      return
    }

    const dbMap = Object.fromEntries(saved.map((s: { id: string; term: string }) => [s.term.toLowerCase(), s.id]))
    setLiveTerms(prev => prev.map(t => {
      const dbId = dbMap[t.term.toLowerCase()]
      return dbId ? { ...t, dbId } : t
    }))

    for (const t of filtered) {
      allSessionTermsRef.current.push({ term: t.term, definition: t.definition, dbId: dbMap[t.term.toLowerCase()] })
    }

    // Include DB id so the extension can offer "mark as known" on the overlay card
    for (const t of filtered) {
      window.postMessage({
        source: 'demist',
        type: 'term',
        term: t.term,
        definition: t.definition,
        termId: dbMap[t.term.toLowerCase()] ?? null,
      }, window.location.origin)
    }
  }

  const scheduleCardDismiss = (id: string, term: string) => {
    const timer = setTimeout(() => {
      cardTimersRef.current.delete(id)
      capture('term_card_auto_dismissed', { chars: term.length })
      setLiveTerms(prev => prev.map(t => t.id === id ? { ...t, dismissing: true } : t))
      setTimeout(() => setLiveTerms(prev => prev.filter(t => t.id !== id)), 380)
    }, 10_000)
    cardTimersRef.current.set(id, timer)
  }

  // Tapping a card pins it open so the user can finish reading
  const pinTerm = (id: string) => {
    const timer = cardTimersRef.current.get(id)
    if (!timer) return
    clearTimeout(timer)
    cardTimersRef.current.delete(id)
    setLiveTerms(prev => prev.map(t => {
      if (t.id === id && !t.pinned) capture('term_card_expanded', { chars: t.term.length })
      return t.id === id ? { ...t, pinned: true } : t
    }))
  }

  // Appends a sentence to the live transcript and, if the user has a translation
  // language set, kicks off an on-device translation for it (never sent anywhere).
  // Chrome's Translator first, then the desktop app's bundled model: both
  // on-device either way, never the cloud, matching definition translation.
  const translateSentenceAt = (idx: number, text: string) => {
    const native = getDemistNative()
    const translated = localTranslateUsable()
      ? localTranslate.translate(text)
      : native
      ? native.translate(text, profileRef.current!.translate_to!)
      : Promise.resolve('')
    const settle = (result: string) => {
      setTranslatedSentences(prev => {
        if (idx >= prev.length) return prev
        const next = [...prev]
        next[idx] = result || ''
        return next
      })
    }
    // A rejection here used to be an unhandled one, which left this sentence on
    // null forever - and null is the "still translating" marker, so the line
    // kept a pending "⋯" under it for the rest of the session with nothing to
    // say it had actually failed. Settling to '' renders the source alone,
    // which is what TranscriptBilingual already does for a failed sentence.
    translated.then(settle, (err) => {
      console.error('[demist] sentence translation failed:', err)
      settle('')
    })
  }

  // replaceLast: true when this final text is closing out a segment whose
  // in-progress preview was already shown via the native interim path (see
  // nativeInterimShowingRef below) - replaces that provisional row instead
  // of appending a second one for the same utterance.
  const appendSentence = (chunkText: string, replaceLast = false) => {
    const idx = replaceLast ? sentenceCountRef.current - 1 : sentenceCountRef.current++
    setSentences(prev => (replaceLast && prev.length > 0) ? [...prev.slice(0, -1), chunkText] : [...prev, chunkText])
    setTranslatedSentences(prev => (replaceLast && prev.length > 0) ? [...prev.slice(0, -1), null] : [...prev, null])
    // Live sentence-by-sentence translation is on-device only: no cloud
    // fallback, since per-sentence cloud calls at this cadence would be slow
    // and costly. Term/glossary definitions still get the cloud fallback above.
    if (profileRef.current?.translate_to && (localTranslateUsable() || getDemistNative())) translateSentenceAt(idx, chunkText)
  }

  // Shared by both transcription paths: the cloud chunk loop (processChunk)
  // and the native on-device session (onTranscript in startRecording) each
  // hand a piece of transcript here. Appends to the live transcript/sentence
  // display and, every ~10s, fires a detect-terms pass. Kept synchronous up
  // to the point detection actually fires (the token fetch below is the only
  // async part) so that stopRecording's flush-on-stop check, which runs right
  // after the native session's stop() resolves, always sees this chunk's text
  // already in detectionBufferRef, not still pending on a promise.
  // sessionId may be null: a recording whose `sessions` row could not be
  // created still transcribes, still shows term cards, and still builds the
  // transcript in memory (see createSessionRow). Only the DB writes are
  // skipped, and stopRecording retries the row and saves everything then.
  const accumulateAndMaybeDetect = (chunkText: string, sessionId: string | null, replaceLast = false, skipDetection = false) => {
    transcriptRef.current = transcriptRef.current ? transcriptRef.current + ' ' + chunkText : chunkText
    if (!speechModeRef.current || !webSpeechHasFiredRef.current) appendSentence(chunkText, replaceLast)

    // The transcript is always kept and shown. Only term detection is skipped,
    // and only when the transcriber itself reported low confidence in this
    // chunk: a rough transcript the student can see and judge is worth having,
    // a confident definition of a word nobody said is not.
    if (skipDetection) return

    // Accumulate text; only call detect-terms periodically. The 10s window
    // exists to bound cloud API cost; that reasoning doesn't apply to the
    // desktop app's on-device model (no per-call cost), so it batches much
    // less there, terms show up noticeably faster after being said. Not
    // shortened further than this: detectTerms calls are serialized through
    // one queue in native/llm.js (a single CPU-bound Llama inference at a
    // time), so a shorter window just grows a backlog instead of actually
    // producing cards any sooner.
    detectionBufferRef.current += (detectionBufferRef.current ? ' ' : '') + chunkText
    const msSinceDetection = Date.now() - lastDetectionTimeRef.current
    const detectionIntervalMs = isElectronNative() ? 4_000 : 10_000
    // Hold the FIRST detection of a session back. In the desktop app the very
    // first detectTerms call is what actually pulls the ~2GB llama.cpp model
    // into memory (it loads lazily on first use, whether or not preloading has
    // got to it yet), and that load blocks its worker and competes for cores.
    // Firing it 4s in put that spike right on top of the first few Whisper
    // segments - the moment transcription latency is most visible - so the
    // opening of a lecture transcribed slowest. Terms appearing a few seconds
    // later costs the user nothing by comparison. Doesn't apply to the cloud
    // path, which has no local model to load, or to the final flush on stop.
    const warmupHoldoff = isElectronNative()
      && isActiveRef.current
      && !termDetectionReadyRef.current
      && !firstDetectionDoneRef.current
      && Date.now() - recordingStartedAtRef.current < FIRST_DETECTION_DELAY_MS
    if (!warmupHoldoff && (msSinceDetection >= detectionIntervalMs || !isActiveRef.current) && detectionBufferRef.current.trim()) {
      firstDetectionDoneRef.current = true
      const toDetect = detectionBufferRef.current
      const context = recentContextRef.current
      // Roll context forward: keep last ~60s worth (~300 chars) as future context
      recentContextRef.current = (context + ' ' + toDetect).trim().slice(-300)
      detectionBufferRef.current = ''
      lastDetectionTimeRef.current = Date.now()
      trackDetection(createClient().auth.getSession().then(({ data: { session } }) => {
        const token = session?.access_token
        if (token) return runDetection(toDetect, sessionId, token, context).catch(e => console.error('runDetection error:', e))
      }).catch(e => console.error('detect-terms auth lookup failed:', e)))
    }
  }

  // ── Whisper path: transcribe audio blob then detect terms ─────────────────────
  // Skips Whisper entirely if audio level was below silence threshold.

  // Silence gate (2026-10-07 fix). The level used to come only from
  // chunkPeakRef, which the DASHBOARD fills from a requestAnimationFrame loop.
  // That loop stops in a background tab and does not exist on any other
  // Demist page, so the moment a student switched to their slides or opened
  // the glossary, every chunk read 0 and was dropped as "silent". Measured on
  // real lectures: 30-50 transcription calls in the first five minutes, then
  // none for the remaining hour. The worklet level keeps flowing regardless.
  // Thresholds differ because the scales do: raw sample peak vs the
  // dashboard's averaged spectrum.
  const processChunk = async (blob: Blob, sessionId: string) => {
    const meter = levelMeterActiveRef.current
    const peak = meter ? samplePeakRef.current : chunkPeakRef.current
    samplePeakRef.current = 0
    chunkPeakRef.current = 0
    if (peak < (meter ? 0.02 : 0.015)) {
      detectionStatsRef.current.silentChunks++
      dlog('[demist] silent chunk skipped (peak', peak.toFixed(3), meter ? 'worklet)' : 'visual)')
      return
    }
    if (blob.size < 500) return
    const supabase = createClient()
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) { console.error('processChunk: no auth token'); return }
      const base = process.env.NEXT_PUBLIC_SUPABASE_URL!
      const chunkIndex = chunkIndexRef.current++

      // Cloud transcription path only: native sessions (mic or system-audio,
      // in Electron) never call processChunk at all (see startRecording:
      // the MediaRecorder loop isn't started when useNativeCapture is true).
      // Lets the transcriber catch itself guessing the wrong language for a chunk.
      const langHint = lectureLangRef.current ? `&lang=${lectureLangRef.current}` : ''
      const txRes = await fetch(`${base}/functions/v1/transcribe?session_id=${encodeURIComponent(sessionId)}&chunk_index=${chunkIndex}${langHint}`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': blob.type || 'audio/webm' },
        body: blob,
      })
      if (!txRes.ok) {
        if (txRes.status === 429) {
          setRecordingWarning('Transcription rate limit reached. Recording continues but text won\'t display until the next hour.')
        } else if (txRes.status === 403) {
          // The server's own count says the browser demo is used up.
          setWebTrialBlocked({ allowed: false, platform: trialPlatform(), remaining: 0, reason: 'You have used your free recordings in the browser.' })
          stopRecordingRef.current('free_limit')
        } else if (txRes.status === 401) {
          setRecordingError('Session expired. Sign in again to continue recording.')
          stopRecordingRef.current('auth_expired')
        } else {
          // Any other status (5xx, 403, ...) used to return here with zero
          // logging and zero user-visible feedback: recording would just go
          // silently dark, chunk after chunk, with nothing to tell it apart
          // from "nothing was said". Surface it instead.
          const body = await txRes.text().catch(() => '')
          console.error(`processChunk: transcribe returned ${txRes.status}`, body)
          setRecordingWarning(`Transcription server error (${txRes.status}). Retrying on the next chunk.`)
        }
        return
      }
      const tx = await txRes.json()
      if (!tx?.text?.trim()) return
      addLanguageVote(langVotesRef.current, tx.language, tx.text)
      // What a rewound video plays again is already written down.
      const said = rewindRef.current ? rewindRef.current.next(tx.text.trim()) : tx.text.trim()
      if (!said) return
      // Whisper's own confidence in this chunk, as a duration-weighted mean
      // log probability (transcribe returns it; see that function for why).
      // Below the floor the transcript is still shown, because a rough
      // transcript is far better than a gap and the user can see for
      // themselves that it is rough - but it is NOT fed to term detection,
      // because the detector cannot tell mangled jargon from real jargon and
      // will write a confident definition for whatever it is handed. That is
      // where "Patriarchs" (Purkinje) and "S-mode" (SA node) came from.
      //
      // null means the provider gave no segments, which is treated as
      // confident: unknown must not silently switch term detection off.
      const conf: number | null = typeof tx.confidence === 'number' ? tx.confidence : null
      // Session-level histogram of chunk confidence, reported once at the end
      // (summariseSession) rather than as an event per chunk. It is what the
      // floor above should be tuned against: >= -0.3, -0.3 to -0.6, -0.6 to
      // -1.0, below -1.0.
      if (conf !== null) {
        const b = detectionStatsRef.current.confBuckets
        b[conf >= -0.3 ? 0 : conf >= -0.6 ? 1 : conf >= -1.0 ? 2 : 3]++
      }
      if (conf !== null && conf < TRANSCRIPT_CONFIDENCE_FLOOR) {
        detectionStatsRef.current.unclearChunks++
        accumulateAndMaybeDetect(said, sessionId, false, true)
        capture('chunk_too_unclear_for_terms', { confidence: Math.round(conf * 100) / 100 })
        dlog(`[demist] chunk transcribed at confidence ${conf.toFixed(2)}, below ${TRANSCRIPT_CONFIDENCE_FLOOR}: showing text, skipping term detection`)
        return
      }
      detectionStatsRef.current.clearChunks++
      accumulateAndMaybeDetect(said, sessionId)
    } catch (e) {
      console.error('processChunk error:', e)
    }
  }

  // Audio processing pipeline: boost quiet audio and normalise volume.
  // Raw stream → gain(2.5×) → compressor → processedStream → MediaRecorder.
  // Pulled out of startRecording so recoverMicStream can rebuild the same
  // graph on a replacement stream without duplicating the wiring.
  const attachAudioGraph = (ctx: AudioContext, rawStream: MediaStream) => {
    const src = ctx.createMediaStreamSource(rawStream)
    micSourceRef.current = src
    const gain = ctx.createGain()
    gain.gain.value = 2.5
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -30
    compressor.knee.value = 20
    compressor.ratio.value = 4
    compressor.attack.value = 0.003
    compressor.release.value = 0.15
    const dest = ctx.createMediaStreamDestination()
    // Branch the analyser off src so the visualizer reads raw levels without
    // a second MediaStreamAudioSourceNode (Chrome only allows one per stream per context).
    const vizAnalyser = ctx.createAnalyser()
    vizAnalyser.fftSize = 512; vizAnalyser.smoothingTimeConstant = 0.78
    src.connect(vizAnalyser)
    vizAnalyserRef.current = vizAnalyser
    src.connect(gain)
    gain.connect(compressor)
    compressor.connect(dest)
    processedStreamRef.current = dest.stream
    void attachLevelMeter(ctx, src, dest)
  }

  // Off-screen loudness for the silence gate (see processChunk). Measures the
  // RAW mic signal, before the gain stage, so "silence" means the room and not
  // our own amplification of it. Its output is silence routed into the
  // recorder's destination, which only exists to keep the node pulled by the
  // graph. If worklets are unavailable the visual meter remains the fallback.
  const attachLevelMeter = async (ctx: AudioContext, src: MediaStreamAudioSourceNode, dest: MediaStreamAudioDestinationNode) => {
    try {
      await ctx.audioWorklet.addModule('/level-worklet.js')
      const node = new AudioWorkletNode(ctx, 'level-meter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
      node.port.onmessage = (e: MessageEvent<number>) => {
        if (e.data > samplePeakRef.current) samplePeakRef.current = e.data
        if (isActiveRef.current && pauseRef.current?.level(e.data, Date.now())) setVideoPaused(pauseRef.current.paused)
      }
      src.connect(node)
      node.connect(dest)
      levelMeterActiveRef.current = true
    } catch (e) {
      levelMeterActiveRef.current = false
      console.warn('[demist] level meter unavailable; silence gate falls back to the on-screen meter:', e)
    }
  }

  // Chrome has been observed (mic-mode, desktop) silently ending the
  // getUserMedia track on some background-tab transitions, not something
  // any of our timer/lock mitigations touch, since those only protect
  // against throttling, not the browser revoking the track outright. Rather
  // than let recording go dead with no signal, listen for the track ending
  // and try to reacquire the same (or default) microphone and rebuild the
  // audio graph in place, keeping the session/transcript intact.
  const recoverMicStream = async () => {
    if (!isActiveRef.current || captureModeRef.current !== 'microphone') return
    setRecordingWarning('Microphone disconnected, reconnecting…')
    const baseAudioConstraints = { echoCancellation: false, noiseSuppression: true, autoGainControl: true }
    const preferredMicId = localStorage.getItem('demist_mic_device_id') || undefined
    try {
      let newStream: MediaStream
      try {
        newStream = await navigator.mediaDevices.getUserMedia({
          audio: preferredMicId ? { ...baseAudioConstraints, deviceId: { exact: preferredMicId } } : baseAudioConstraints,
          video: false,
        })
      } catch {
        newStream = await navigator.mediaDevices.getUserMedia({ audio: baseAudioConstraints, video: false })
      }
      if (!isActiveRef.current) { newStream.getTracks().forEach(t => t.stop()); return }
      streamRef.current?.getTracks().forEach(t => t.stop())
      streamRef.current = newStream
      newStream.getAudioTracks().forEach(track => track.addEventListener('ended', recoverMicStream, { once: true }))
      if (audioProcessingCtxRef.current) attachAudioGraph(audioProcessingCtxRef.current, newStream)
      // The desktop app's on-device session captured the old (now-dead)
      // stream in its own AudioContext/worklet at startNativeSession time,
      // independent of the gain/visualizer graph attachAudioGraph rebuilds
      // above. Without this, transcription silently produced nothing for
      // the rest of the session after any mic reconnect, while this
      // function reported success and cleared the warning.
      if (nativeSessionRef.current) await nativeSessionRef.current.rebindStream(newStream)
      setRecordingWarning(null)
    } catch (e) {
      console.error('recoverMicStream failed:', e)
      setRecordingWarning('Microphone disconnected and could not be reconnected. Please start a new session.')
      stopRecordingRef.current('mic_lost')
    }
  }

  // The `sessions` row a recording hangs off. Returns null rather than throwing
  // when it cannot be created, because every caller's right answer is to carry
  // on without one. Three attempts: the failure this exists for is a momentary
  // one (a laptop that has just woken, a campus network mid-handover), and
  // those clear in seconds.
  const createSessionRow = async (mode: CaptureMode, phase: 'start' | 'recovery' = 'start'): Promise<string | null> => {
    let lastCode: string | null = null
    let lastMessage: string | null = null

    // Resolve the user here rather than trusting userIdRef, which is populated
    // by the dashboard's mount effect - a completely unrelated code path. If
    // that effect has not finished, or the component mounted in a state where
    // it never ran, the insert went out with user_id: null, which fails the
    // RLS WITH CHECK (auth.uid() = user_id) because NULL is not true. The row
    // never existed, the recording carried on, and the lecture was lost.
    //
    // Observed repeatedly in production: a user on 2026-09-20 signed up,
    // recorded, saw four term cards, and had zero sessions and zero terms
    // written. An insert that needs the user id should fetch the user id.
    if (!userIdRef.current) {
      try {
        const { data: { session } } = await createClient().auth.getSession()
        if (session?.user?.id) {
          userIdRef.current = session.user.id
          console.warn('[demist] userIdRef was empty at session creation; resolved it from the auth session')
          capture('session_user_id_recovered', { phase })
        }
      } catch (e) {
        console.error('[demist] could not resolve the user for the session row:', e)
      }
    }
    if (!userIdRef.current) {
      // Genuinely signed out. Distinct from an insert that was rejected, and
      // worth its own signal: retrying cannot help and the cause is different.
      console.error('[demist] no authenticated user, cannot create a session row')
      capture(phase === 'recovery' ? 'session_lost' : 'session_create_failed', {
        mode, code: 'no_user', message: null, native: isElectronNative(),
      })
      return null
    }

    // From the timetable, already in memory: no wait, never throws, and null
    // unless the module above it is that class's (lib/classNow.ts). Not on
    // recovery, which runs when a lecture ends and the next class may be near.
    const name = phase === 'start' ? recordingName(sessionSubjectRef.current) : null

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const { data, error } = await createClient()
          .from('sessions')
          .insert({
            user_id: userIdRef.current,
            subject: sessionSubjectRef.current || profileRef.current?.course,
            year_of_study: profileRef.current?.year_of_study,
            capture_mode: mode,
            ...(name ? { name } : {}),
          })
          .select('id').single()
        if (!error && data?.id) return data.id as string
        lastCode = error?.code ?? 'no_row'
        lastMessage = error?.message ?? 'no row returned'
        console.warn(`[demist] session insert attempt ${attempt} failed:`, lastMessage)
      } catch (e) {
        lastCode = 'threw'
        lastMessage = e instanceof Error ? e.message : String(e)
        console.warn(`[demist] session insert attempt ${attempt} threw:`, e)
      }
      if (attempt < 3) await new Promise(r => setTimeout(r, attempt * 800))
    }
    // The user already gets told (setSessionSyncWarning at both call sites).
    // This is the half that was missing: for 14 days in Sep 2026, 75 recordings
    // started and only 61 `sessions` rows existed, and the 19% gap was visible
    // NOWHERE except each user's own browser console. Three people lost every
    // recording they ever made and the first anyone knew of it was a manual
    // PostHog-to-Postgres diff. A console.warn is not monitoring.
    //
    // `phase` matters more than it looks: a 'start' failure is usually
    // transient and recoverable on stop, while a 'recovery' failure means the
    // lecture is genuinely gone. They need to be countable separately, because
    // only the second one is data loss.
    capture(phase === 'recovery' ? 'session_lost' : 'session_create_failed', {
      mode,
      code: lastCode,
      message: lastMessage?.slice(0, 200) ?? null,
      native: isElectronNative(),
    })
    return null
  }

  const startRecording = async (mode: CaptureMode = 'microphone') => {
    if (isActiveRef.current || startingRef.current) return
    // Desktop app only (nativeModelsReady is always true elsewhere): don't
    // let a session start into an in-progress model download, which would
    // otherwise silently lose whatever's said until the download finishes.
    if (isElectronNative() && !nativeModelsReady) {
      setRecordingError(nativeModelsError ?? 'Still getting ready, one moment…')
      return
    }
    startingRef.current = true
    captureModeRef.current = mode
    setCapturedTabTitle(null)

    // Fire-and-forget, still within the click gesture: if the on-device
    // translation model hasn't been downloaded on this device yet, this is
    // the one guaranteed real user gesture every session goes through, so
    // it's the right place to let Chrome ask for it (see useNativeTranslate).
    if (profileRef.current?.translate_to) localTranslate.start(profileRef.current.translate_to)

    // Paywall gate: no-op while PAYWALL_ENABLED is false
    if (userIdRef.current) {
      const gate = await checkRecordingLimit(createClient(), userIdRef.current)
      if (!gate.allowed) {
        startingRef.current = false
        setRecordingError(gate.reason ?? 'Recording limit reached.')
        return
      }
      // Separate from the Pro-plan gate above: this one caps web itself
      // (Windows/Mac browser, lifetime), not a plan. A real download CTA
      // belongs in a modal, not the inline recordingError text, so it's its
      // own state - see TrialLimitModal.
      const trialGate = await checkWebTrialLimit(createClient(), userIdRef.current)
      if (!trialGate.allowed) {
        startingRef.current = false
        setWebTrialBlocked(trialGate)
        return
      }
    }

    // Create and resume AudioContext synchronously within the user gesture: if deferred past
    // any await, iOS Safari considers the gesture consumed and keeps the context suspended.
    const audioCtx = new AudioContext()
    audioCtx.resume()
    audioProcessingCtxRef.current = audioCtx

    let stream: MediaStream
    if (mode === 'tab') {
      let tabStream: MediaStream | null
      try {
        tabStream = await startTabCapture()
      } catch (err) {
        audioCtx.close()
        audioProcessingCtxRef.current = null
        startingRef.current = false
        setRecordingError((err as Error)?.message || (isElectronNative()
          ? 'Could not capture system audio. Make sure something is actually playing audio on this PC.'
          : 'No audio detected. Make sure to select a browser tab, not a window or screen. Also check the "Share tab audio" checkbox in the sharing dialog.'))
        return
      }
      if (!tabStream) {
        // User cancelled the tab picker
        audioCtx.close()
        audioProcessingCtxRef.current = null
        startingRef.current = false
        return
      }
      stream = tabStream
      const audioTrack = stream.getAudioTracks()[0]
      setCapturedTabTitle(audioTrack?.label || (isElectronNative() ? 'System audio' : 'Browser tab'))
      audioTrack?.addEventListener('ended', () => {
        if (!isActiveRef.current) return
        setRecordingError('The shared tab was closed or sharing was stopped.')
        stopRecordingRef.current('share_ended')
      })
    } else {
      const baseAudioConstraints = { echoCancellation: false, noiseSuppression: true, autoGainControl: true }
      const preferredMicId = localStorage.getItem('demist_mic_device_id') || undefined
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: preferredMicId ? { ...baseAudioConstraints, deviceId: { exact: preferredMicId } } : baseAudioConstraints,
          video: false,
        })
      } catch (err) {
        // The saved microphone may have been unplugged or renamed: fall back
        // to the system default rather than blocking recording entirely.
        let fallbackStream: MediaStream | null = null
        if (preferredMicId && (err as DOMException)?.name === 'OverconstrainedError') {
          try {
            fallbackStream = await navigator.mediaDevices.getUserMedia({ audio: baseAudioConstraints, video: false })
          } catch { /* fall through to the error path below */ }
        }
        if (!fallbackStream) {
          audioCtx.close()
          audioProcessingCtxRef.current = null
          startingRef.current = false
          // This is the exact moment real usage data pointed at: roughly a
          // third of people who finish onboarding never start a first
          // recording, and this getUserMedia failure was previously both a
          // bare alert() - the one raw alert left in this whole flow, every
          // sibling failure (tab capture, session creation) already uses
          // setRecordingError - AND invisible to analytics, so there was no
          // way to tell "this is common" from "this never happens." Neither
          // gap is acceptable at exactly the point a brand-new user decides
          // whether to come back.
          const name = (err as DOMException)?.name
          capture('mic_permission_error', { name })
          setRecordingError(
            name === 'NotAllowedError'
              ? 'Microphone access was blocked. Click the lock or camera icon in your browser’s address bar, allow microphone access, then try again.'
              : name === 'NotFoundError'
              ? 'No microphone was found. Check that one is connected and try again.'
              : name === 'NotReadableError'
              ? 'Your microphone couldn’t be accessed. Another app may be using it; close anything else using it and try again.'
              : 'Microphone access is needed to use Demist.',
          )
          return
        }
        stream = fallbackStream
      }
    }
    streamRef.current = stream
    if (mode === 'microphone') {
      stream.getAudioTracks().forEach(track => track.addEventListener('ended', recoverMicStream, { once: true }))
    }
    const online = videoModeRef.current && mode === 'tab'
    pauseRef.current = online ? new PauseWatcher() : null
    rewindRef.current = online ? new RewindFilter() : null
    setVideoPaused(false)
    attachAudioGraph(audioCtx, stream)
    sessionIdRef.current = null

    // Creating the session row is a NETWORK call, and it used to be able to
    // stop a recording dead: a failure here tore the microphone down and put up
    // a bare alert(), so on a flaky or captive network the desktop app - which
    // transcribes entirely on this machine and needs nothing from a server to
    // do it - simply refused to record. That is the same shape of failure as
    // the certification report ("primary functionality does not work"), just
    // from a different cause, and it is the one case where the app's own
    // architecture makes the dependency avoidable.
    //
    // So: try, retry, and if it still fails RECORD ANYWAY. The transcript is
    // the thing the user is in the room for; the row it eventually hangs off
    // can be created when the network comes back (see stopRecording).
    const sessionId = await createSessionRow(mode)
    sessionIdRef.current = sessionId
    setSessionSyncWarning(sessionId ? null : (
      isElectronNative()
        ? 'No connection to your account, so this session is being kept on this computer for now. Transcription works normally and Demist will save it when the connection is back.'
        : 'No connection to your account. Recording continues and Demist will try to save it when you stop.'
    ))
    if (!sessionId) console.error('[demist] could not create the session row; recording locally and will save on stop')
    isActiveRef.current = true
    sentTermsRef.current = new Set()
    lectureLangRef.current = null
    langVotesRef.current = []
    langHeldRef.current = ''
    langChecksRef.current = 0
    sentenceCountRef.current = 0
    transcriptRef.current = ''
    // Per-session, not global: eligibility depends on this session's subject.
    transcriptEligibleRef.current = null
    lastPersistedTranscriptRef.current = ''
    chunkIndexRef.current = 0
    detectionBufferRef.current = ''
    recentContextRef.current = ''
    lastDetectionTimeRef.current = Date.now()
    chunkIntervalRef.current = 5_000
    zeroTermChunksRef.current = 0
    detectionStatsRef.current = { ok: 0, failed: 0, lastFailure: null, lastFailureDetail: null, unclearChunks: 0, clearChunks: 0, silentChunks: 0, confBuckets: [0, 0, 0, 0], vocabCards: 0 }
    lastVocabCardAtRef.current = 0
    setSessionSummary(null)
    chunkPeakRef.current = 0
    recordingStartedAtRef.current = Date.now()
    lostMarksRef.current = []
    unsavedMarksRef.current = []
    setLostMarks([])
    backgroundedDuringRecordingRef.current = false
    firstDetectionDoneRef.current = false
    firstTranscriptLoggedRef.current = false
    nativeReadyAtRef.current = null
    firstTranscriptMsRef.current = null
    if (nativeWatchdogRef.current) { clearTimeout(nativeWatchdogRef.current); nativeWatchdogRef.current = null }
    stickyWarningRef.current = null
    setSystemAudioSilent(false)
    noTranscriptAlertsRef.current = 0
    webSpeechFinalRef.current = ''
    allSessionTermsRef.current = []
    sessionTermNamesRef.current = []
    startingRef.current = false
    setIsRecording(true); setElapsed(0); setLiveTerms([]); setSessionGlossary([]); setRecordingError(null)
    setSentences([]); setTranslatedSentences([])
    setLiveSessionId(sessionId)
    setWakeLockUnsupported(!wakeLockSupported())
    window.postMessage({ source: 'demist', type: 'recording-started' }, window.location.origin)
    let lengthWarned = false
    // null: not asked yet. Only ever true once the database has confirmed it.
    let freeCap: boolean | null = isElectronNative() ? false : null
    timerRef.current = setInterval(() => { if (pauseRef.current?.tick(Date.now())) setVideoPaused(pauseRef.current.paused); setElapsed(() => {
      // From the clock, not by counting ticks: this timer stops while the
      // machine sleeps, so a counter never reached the limit below and one
      // recording left open through a closed lid ran for 20 hours.
      const next = Math.floor((Date.now() - recordingStartedAtRef.current) / 1000)
      // A real session on 2026-09-16 ran for 6.8 hours: someone started a
      // recording and walked away. Nothing stopped it. On the web path that
      // bills per chunk for hours of an empty room, on every path it produces
      // a transcript too long to be useful, and it silently poisons every
      // duration average in the product's own analytics.
      //
      // Warn rather than stop first, because a genuine all-day workshop is
      // rare but not impossible and losing it would be far worse than the
      // waste. The hard stop is a normal stopRecording(), so the transcript,
      // terms and summary are all saved exactly as if the user had pressed it.
      if (freeCap === null && next >= FREE_LECTURE_WARN_MINUTES * 60 && userIdRef.current) {
        freeCap = false
        const startedAt = recordingStartedAtRef.current
        void confirmLectureCapped(createClient(), userIdRef.current).then(capped => {
          if (!capped || !isActiveRef.current || recordingStartedAtRef.current !== startedAt) return
          freeCap = true
          setRecordingWarning(`Until you subscribe, recordings in the browser stop at ${FREE_LECTURE_MINUTES} minutes, so this one is about to end. The words explained so far are kept.`)
        })
      }
      if (freeCap && next >= FREE_LECTURE_MINUTES * 60) {
        freeCap = false
        capture('free_lecture_limit_reached', { minutes: FREE_LECTURE_MINUTES, plan_source: planSource })
        setWebTrialBlocked({
          allowed: false,
          kind: 'lecture',
          platform: trialPlatform(),
          reason: `Until you subscribe, recordings in the browser stop at ${FREE_LECTURE_MINUTES} minutes.`,
        })
        stopRecordingRef.current('free_limit')
      }
      if (next >= RECORDING_WARN_SECONDS && !lengthWarned) {
        lengthWarned = true
        setRecordingWarning('This recording has been running for three hours. If you have finished, press stop so Demist can save and summarise it.')
        capture('recording_length_warning', { hours: 3 })
      }
      if (next >= RECORDING_MAX_SECONDS) {
        capture('recording_auto_stopped', { hours: RECORDING_MAX_SECONDS / 3600 })
        setRecordingWarning('Demist stopped this recording after four hours and saved it. Start a new one if your lecture is still going.')
        stopRecordingRef.current('max_length')
      }
      return next
    }) }, 1000)

    // Keep the screen on for the duration of the recording so audio capture
    // isn't interrupted when the device locks.
    await requestWakeLock()
    reacquireWakeLockOnVisibility()

    // Hold a Web Lock for the duration of recording so Chrome doesn't throttle
    // background-tab timers (which would delay the 10-second Whisper chunk loop).
    if ('locks' in navigator) {
      navigator.locks.request('demist-recording', () => new Promise<void>(resolve => {
        webLockReleaseRef.current = resolve
      })).catch(() => {})
    }

    // The wake lock above stops the screen locking, which is the easy half.
    // The half it cannot solve is the student switching to another app:
    // mobile browsers suspend a backgrounded tab's audio pipeline outright,
    // so the recording quietly stops producing chunks while the UI still says
    // "recording". A 50-minute lecture comes back as six minutes and nothing
    // ever said so.
    //
    // Not capped and not blocked, deliberately. A phone user has nowhere to
    // be sent (the desktop app cannot run on their phone), and capping a
    // surface this unreliable would just spend their free recordings on
    // sessions that were never going to work. Telling them is the honest
    // intervention: say it up front, and say it again if it actually happens.
    if (isMobileUA() && !isElectronNative()) {
      setRecordingWarning('Recording in a phone browser: keep this tab open and in the foreground, or the recording will stop. For a whole lecture, the Windows or Mac app is far more reliable.')
      const onVisibility = () => {
        if (document.visibilityState === 'hidden' && isActiveRef.current) {
          backgroundedDuringRecordingRef.current = true
          capture('mobile_recording_backgrounded', { elapsed_s: Math.round((Date.now() - recordingStartedAtRef.current) / 1000) })
        } else if (document.visibilityState === 'visible' && backgroundedDuringRecordingRef.current && isActiveRef.current) {
          setRecordingWarning('This tab was in the background, so part of your lecture may be missing. Phone browsers pause recording when you switch apps.')
        }
      }
      document.addEventListener('visibilitychange', onVisibility)
      visibilityCleanupRef.current = () => document.removeEventListener('visibilitychange', onVisibility)
    }

    // Covers both capture modes in Electron, not just the microphone:
    // startNativeSession just streams whatever MediaStream it's handed
    // through the same on-device pipeline, so system-audio ('tab' mode,
    // labeled "System audio" in the desktop app - see tabCapture.ts) needs
    // this exactly as much as the microphone does. Originally only checked
    // mode === 'microphone', which meant System Audio capture on desktop
    // silently fell through to the cloud MediaRecorder/processChunk loop
    // below (real per-use OpenAI/Groq cost) and could even start Web
    // Speech recognition (real audio sent to Google's servers) - a genuine
    // break of "nothing leaves the device" for that one feature specifically.
    const useNativeCapture = isElectronNative() && (mode === 'microphone' || mode === 'tab')
    let recordingMode: 'native' | 'whisper+speech_api' | 'whisper' = 'whisper'

    dlog('[demist] capture path decision: useNativeCapture =', useNativeCapture, '(mode:', mode, ', isElectronNative:', isElectronNative(), ')')

    if (useNativeCapture) {
      // Fully on-device: raw PCM streamed to Whisper via an AudioWorklet +
      // native segmenter (desktop/native/whisper.js + pcm-segmenter.js).
      // Web Speech must NOT start here: it routes audio through Google's
      // servers, which would falsify "nothing leaves the device", and the
      // cloud MediaRecorder/processChunk loop never runs in this branch.
      recordingMode = 'native'
      let myEpoch = sessionEpochRef.current
      try {
        nativeInterimShowingRef.current = false
        // Tear down any graph left over from a previous attempt before
        // starting another. This ref used to just be overwritten, which
        // orphaned the old AudioWorklet: it kept running and kept streaming
        // PCM into the same native session, so the segmenter received two
        // interleaved copies of the audio and nothing could stop the leaked
        // one (its handle was gone). Confirmed from a real session log
        // showing two independent frame counters climbing in parallel.
        if (nativeSessionRef.current) {
          console.warn('[demist] a previous native session was still attached; stopping it first')
          await nativeSessionRef.current.stop().catch(e => console.error('[demist] stopping stale native session failed:', e))
          nativeSessionRef.current = null
        }
        myEpoch = ++sessionEpochRef.current
        // Audio is captured from this moment, but the native model may still
        // be loading; say so rather than showing an empty transcript.
        setRecordingWarning('Getting transcription ready… your audio is being recorded and will appear shortly.')
        // Share the audio graph attachAudioGraph already built rather than
        // letting nativeSession stand up a second AudioContext. Two contexts
        // pulling one microphone compete, and the measured result was the
        // renderer delivering 0.1 PCM frames/sec against an expected 10.
        const sharedGraph = audioProcessingCtxRef.current && micSourceRef.current
          ? { context: audioProcessingCtxRef.current, source: micSourceRef.current }
          : null
        // Listen back: Pro only, desktop 1.0.11+ only (start() returns null
        // otherwise). Whether the file is KEPT is decided when the lecture
        // ends, by the same rule as the transcript.
        if (lectureAudioRef.current) { void lectureAudioRef.current.discard('superseded'); lectureAudioRef.current = null }
        if (isProRef.current && userIdRef.current && streamRef.current) {
          lectureAudioRef.current = await LectureAudioRecorder.start(userIdRef.current, streamRef.current)
        }
        lectureAudioRef.current?.markTranscriptionClockStart()
        const handle = await startNativeSession(streamRef.current!, {
          isStale: () => sessionEpochRef.current !== myEpoch || !isActiveRef.current,
          onReady: () => {
            setRecordingWarning(null)
            nativeReadyAtRef.current = Date.now()
            capture('native_session_ready', { ms_to_ready: Date.now() - recordingStartedAtRef.current, capture_mode: mode, ...deviceProfile() })
            // Watchdog: nothing transcribed long after the engine was ready.
            // Repeats, and reaches the student through a Windows notification
            // as well as the banner: a student who presses record and looks
            // at the lecturer never sees a banner (2026-11: five sessions of
            // 18-74 minutes recorded nothing, all with a warning on screen).
            if (nativeWatchdogRef.current) clearTimeout(nativeWatchdogRef.current)
            const readyAt = Date.now()
            const armWatchdog = (delayMs: number) => {
              nativeWatchdogRef.current = setTimeout(() => {
                nativeWatchdogRef.current = null
                if (!isActiveRef.current || firstTranscriptLoggedRef.current) return
                const alerts = ++noTranscriptAlertsRef.current
                capture('native_no_transcript', { secs_since_ready: Math.round((Date.now() - readyAt) / 1000), alerts, capture_mode: mode })
                const message = mode === 'tab'
                  ? 'Nothing has been transcribed yet. Check that the lecture is actually playing with sound on this PC, then restart the recording.'
                  : 'Nothing has been transcribed yet. If your lecturer is speaking, check your microphone is selected and unmuted in Profile, and that Windows allows Demist to use it, then restart the recording.'
                stickyWarningRef.current = message
                setRecordingWarning(message)
                desktopAlert('Demist is not hearing anything', mode === 'tab'
                  ? 'Nothing has been written down yet. Check the lecture is playing with sound.'
                  : 'Nothing has been written down yet. Check your microphone is on and not muted.')
                if (alerts < 3) armWatchdog(NO_TRANSCRIPT_REPEAT_MS)
              }, delayMs)
            }
            armWatchdog(NATIVE_NO_TRANSCRIPT_MS)
          },
          onTranscript: (heard, startMs) => {
            const text = rewindRef.current ? rewindRef.current.next(heard) : heard
            if (!text) {
              // All of it was a rewind: take the live preview row away again.
              if (nativeInterimShowingRef.current) {
                setSentences(p => p.slice(0, -1)); setTranslatedSentences(p => p.slice(0, -1))
                sentenceCountRef.current--
                nativeInterimShowingRef.current = false
              }
              return
            }
            // Where this text will start in the transcript: accumulate joins
            // pieces with one space.
            lectureAudioRef.current?.note(startMs, transcriptRef.current ? transcriptRef.current.length + 1 : 0)
            if (!firstTranscriptLoggedRef.current) {
              firstTranscriptLoggedRef.current = true
              firstTranscriptMsRef.current = Date.now() - recordingStartedAtRef.current
              // Words are arriving, so whatever the sticky warning said is over.
              const sticky = stickyWarningRef.current
              stickyWarningRef.current = null
              if (sticky) setRecordingWarning(w => (w === sticky ? null : w))
              setSystemAudioSilent(false)
              dlog(`[demist] first transcript ${Date.now() - recordingStartedAtRef.current} ms after recording started`)
            }
            dlog('[demist] FINAL transcript received:', text)
            // NOT gated on a session id any more. It used to be, so a recording
            // whose `sessions` row could not be created transcribed perfectly
            // well inside the worker and then threw every word away before it
            // reached the screen.
            accumulateAndMaybeDetect(text, sessionIdRef.current, nativeInterimShowingRef.current)
            nativeInterimShowingRef.current = false
          },
          // Best-effort live preview of whatever Whisper is still listening
          // to, shown immediately rather than waiting for a natural pause to
          // close the segment (see pcm-segmenter.js: that wait is what's
          // right for final-transcript accuracy, but on its own left nothing
          // on screen for however long the speaker talked continuously,
          // confirmed by testing up to the full 15s worst case). Purely
          // visual: never touches transcriptRef/detectionBufferRef, so it
          // can't affect term detection or the stored transcript, and the
          // real onTranscript above always follows for the same utterance
          // and replaces this row rather than leaving it in place.
          onInterimTranscript: (text) => {
            dlog('[demist] interim transcript received:', text)
            if (!nativeInterimShowingRef.current) {
              // Reserve this sentence's index now (matching what
              // appendSentence would do), so the eventual finalizing
              // accumulateAndMaybeDetect(text, sid, true) call above computes
              // the same index and replaces this exact row instead of
              // drifting out of sync with translatedSentences.
              sentenceCountRef.current++
              setSentences(prev => [...prev, text])
              setTranslatedSentences(prev => [...prev, null])
            } else {
              setSentences(prev => prev.length > 0 ? [...prev.slice(0, -1), text] : [...prev, text])
            }
            nativeInterimShowingRef.current = true
          },
          onModelProgress: (label, pct) => {
            // Same distinction the idle screen makes: a bundled model being
            // read off disk is not a download, and saying it is tells a user
            // mid-lecture that their connection is the problem.
            setRecordingWarning(pct >= 100
              ? null
              : `${partialProgressSeenRef.current.has(label) ? 'Downloading' : 'Preparing'} ${friendlyModelName(label)}… ${pct}%`)
          },
          // Previously console-only, which meant the one failure the user
          // most needs to know about - on-device transcription having died
          // while the recording carries on looking perfectly healthy - was
          // invisible outside DevTools.
          onError: (message) => {
            console.error('[demist] native session error:', message)
            const { code, detail } = nativeMessageCode(message)
            capture('native_session_error', { code, detail, ...nativeFailureContext(), capture_mode: mode, secs_in: Math.round((Date.now() - recordingStartedAtRef.current) / 1000) })
            if (code === 'mic_muted' || code === 'mic_silent') {
              stickyWarningRef.current = message
              desktopAlert('Your microphone is muted', 'Demist cannot hear anything. Unmute your microphone, or choose another one in Profile.')
            } else if (code === 'system_audio_silent') {
              // Only "waiting", so no notification, but it must not linger
              // once words arrive either.
              stickyWarningRef.current = message
              setSystemAudioSilent(true)
            }
            setRecordingWarning(message)
          },
          systemAudio: mode === 'tab',
          onCaptureGap: (seconds) => {
            capture('native_capture_gap', { seconds, capture_mode: mode, ...nativeFailureContext() })
            const minutes = Math.max(1, Math.round(seconds / 60))
            setRecordingWarning(`Your computer was asleep for about ${minutes} minute${minutes === 1 ? '' : 's'}, so that part was not recorded. Recording has carried on.`)
          },
          // Not an error, and retractable: the worker sends '' once the
          // condition clears, which puts the banner away again.
          onNotice: (message) => {
            if (message) {
              console.warn('[demist] session notice:', message)
              capture('native_session_notice', { ...nativeMessageCode(message), ...nativeFailureContext(), capture_mode: mode, secs_in: Math.round((Date.now() - recordingStartedAtRef.current) / 1000) })
            }
            // A retraction puts back the sticky warning, not an empty banner.
            setRecordingWarning(message || stickyWarningRef.current)
          },
        }, sharedGraph)
        // One last check: the recording may have been stopped or restarted
        // during attachGraph itself, after isStale was consulted.
        if (sessionEpochRef.current !== myEpoch || !isActiveRef.current) {
          console.warn('[demist] native session finished starting but is already stale; tearing it down')
          await handle.stop().catch(e => console.error('[demist] tearing down stale native session failed:', e))
        } else {
          nativeSessionRef.current = handle
        }
      } catch (e) {
        // An abandoned attempt: the student stopped, or stopped and started
        // again, while this one was still loading. Its failure is expected,
        // and the stop below would end the NEWER recording with "Could not
        // start transcription" (four students, 2026-10/11).
        if (sessionEpochRef.current !== myEpoch || !isActiveRef.current) {
          console.warn('[demist] an abandoned native session start ended:', e)
        } else {
          console.error('[demist] failed to start native session:', e)
          capture('native_session_start_failed', { ...nativeMessageCode(String((e as Error)?.message ?? e)), ...nativeFailureContext(), capture_mode: mode })
          // Clear the "Preparing on-device transcription…" notice: it is set
          // just before startNativeSession and only cleared by onReady, so on
          // any failure path it used to sit on screen forever, telling the user
          // to keep waiting for something that had already given up.
          setRecordingWarning(null)
          setRecordingError('Could not start transcription, so this recording was stopped. Try again; if it keeps happening, restart Demist.')
          // Stop, don't carry on. The recording used to keep running with the
          // error on screen and nothing listening, and a student who missed the
          // message could record a whole lecture into nothing: that is the
          // likeliest reading of a 59-minute desktop session on 2026-09-29 that
          // ended with no transcript at all.
          void stopRecordingRef.current('native_fatal')
        }
      }
    } else {
      // ── Cloud transcription: chunk loop ─────────────────────────────────────
      const doChunk = () => {
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4'
        // Use raw getUserMedia stream: Chrome suspends AudioContext in background tabs
        // but always delivers audio from getUserMedia regardless of tab visibility.
        const recorder = new MediaRecorder(streamRef.current!, { mimeType })
        recorderRef.current = recorder
        const chunks: Blob[] = []
        recorder.ondataavailable = (e: BlobEvent) => { if (e.data.size > 0) chunks.push(e.data) }
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: mimeType })
          const sid = sessionIdRef.current
          if (sid) processChunk(blob, sid)
          if (isActiveRef.current) doChunk()
        }
        recorder.start()
        chunkTimerRef.current = setTimeout(() => { if (recorder.state === 'recording') recorder.stop() }, chunkIntervalRef.current)
      }

      doChunk()

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const SpeechRecognitionAPI = typeof window !== 'undefined' ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null) : null
      // In video mode only what the tab plays is wanted: this listens to the
      // microphone, and would write a rewound part down again.
      if (SpeechRecognitionAPI && !(videoModeRef.current && mode === 'tab')) {
        recordingMode = 'whisper+speech_api'
        speechModeRef.current = true
        webSpeechHasFiredRef.current = false
        hasInterimRef.current = false

        const recognition = new SpeechRecognitionAPI()
        recognition.continuous = true
        recognition.interimResults = true
        recognition.lang = 'en-US'
        recognitionRef.current = recognition
        let consecutiveNoSpeech = 0

        const noResultWatchdog = setTimeout(() => {
          if (!isActiveRef.current || webSpeechHasFiredRef.current) return
          speechModeRef.current = false
          try { recognition.stop() } catch { /* ignore */ }
        }, 5_000)

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        recognition.onresult = (event: any) => {
          clearTimeout(noResultWatchdog)
          webSpeechHasFiredRef.current = true
          consecutiveNoSpeech = 0
          let interimText = ''
          let finalText = ''
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const t = event.results[i][0].transcript
            if (event.results[i].isFinal) finalText += t + ' '
            else interimText += t
          }
          if (interimText) {
            setSentences(prev => {
              if (hasInterimRef.current && prev.length > 0) return [...prev.slice(0, -1), interimText]
              hasInterimRef.current = true
              return [...prev, interimText]
            })
          }
          if (finalText.trim()) {
            webSpeechFinalRef.current += finalText.trim() + ' '
            setSentences(prev => {
              const base = hasInterimRef.current && prev.length > 0 ? prev.slice(0, -1) : prev
              hasInterimRef.current = false
              return [...base, finalText.trim()]
            })
          }
        }

        recognition.onend = () => {
          if (isActiveRef.current && speechModeRef.current) {
            try { recognition.start() } catch { /* already starting */ }
          }
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        recognition.onerror = (event: any) => {
          if (event.error === 'no-speech') {
            consecutiveNoSpeech++
            if (consecutiveNoSpeech >= 3 && !webSpeechHasFiredRef.current) {
              speechModeRef.current = false
              clearTimeout(noResultWatchdog)
            }
            return
          }
          speechModeRef.current = false
          clearTimeout(noResultWatchdog)
        }

        recognition.start()
      }
    }

    // has_session_row closes a diagnostic loop that cost hours twice. Comparing
    // recording_started in PostHog against rows in Postgres is the only way to
    // notice a lost recording, and it needs a cross-system join, a matching
    // time window and an assumption that distinct_id maps to user_id - and on
    // 2026-09-21 that comparison showed 7 starts against 5 rows with NO
    // session_create_failed event to explain the gap, which left the cause
    // genuinely unknown. Carrying the answer on the event itself means the
    // next gap is one breakdown, not an investigation.
    capture('recording_started', {
      subject: sessionSubjectRef.current || profileRef.current?.course,
      mode: recordingMode,
      capture_mode: mode,
      has_session_row: !!sessionIdRef.current,
      native: isElectronNative(),
    })
  }

  // Whichever engine produced more text. Same rule the end-of-session write
  // has always used, extracted so the autosave cannot drift from it.
  const currentTranscriptText = () => {
    const whisperTx = transcriptRef.current.trim()
    const speechTx = webSpeechFinalRef.current.trim()
    return speechTx.length > whisperTx.length ? speechTx : whisperTx
  }

  // Writes the transcript so far, applying the mic-mode retention gate once
  // per session and caching the answer. Safe to call repeatedly: it is a
  // plain UPDATE and skips when nothing has changed since the last write.
  const persistTranscript = async (sessionId: string | null) => {
    if (!sessionId) return
    const tx = currentTranscriptText()
    if (!tx || tx === lastPersistedTranscriptRef.current) return
    try {
      const sb = createClient()
      if (transcriptEligibleRef.current === null) {
        if (captureModeRef.current !== 'microphone') {
          transcriptEligibleRef.current = true
        } else {
          const supportNeed = profileRef.current?.support_need
          if (supportNeed && supportNeed !== 'none') {
            transcriptEligibleRef.current = true
          } else {
            const subject = sessionSubjectRef.current || profileRef.current?.course || ''
            const { data: consent } = await sb
              .from('lecturer_consents')
              .select('id')
              .ilike('module_name', subject.trim().replace(/[%_]/g, c => '\\' + c))
              .maybeSingle()
            transcriptEligibleRef.current = !!consent
          }
        }
      }
      if (!transcriptEligibleRef.current) return
      const { error } = await sb.from('sessions').update({ transcript: tx }).eq('id', sessionId)
      if (!error) lastPersistedTranscriptRef.current = tx
    } catch (e) {
      // Never surfaced to the user: this is a background safety net running
      // mid-lecture, and the end-of-session write is still to come.
      console.error('transcript autosave failed:', e)
    }
  }

  // Decides what this session caught and shows it: the review sheet when
  // there are terms, otherwise the empty or failed summary. Detached from
  // stopRecording on purpose: waiting for in-flight detection here must never
  // hold up saving the transcript.
  const summariseSession = async (sid: string | null) => {
    const durationSec = Math.round((Date.now() - recordingStartedAtRef.current) / 1000)
    // The final flush and any detection still running. Bounded, so a hung
    // request cannot leave the user with no summary at all.
    await Promise.race([
      Promise.allSettled([...inflightDetectionsRef.current]),
      new Promise(r => setTimeout(r, 12_000)),
    ])
    const stats = detectionStatsRef.current
    const outcome = classifySession({
      termsCount: allSessionTermsRef.current.length,
      transcriptChars: currentTranscriptText().length,
      durationSec,
      detectOk: stats.ok,
      detectFailed: stats.failed,
      unclearChunks: stats.unclearChunks,
      clearChunks: stats.clearChunks,
    })
    const props = {
      duration_seconds: durationSec,
      detect_ok: stats.ok,
      detect_failed: stats.failed,
      unclear_chunks: stats.unclearChunks,
      last_failure_detail: stats.lastFailureDetail,
      silent_chunks: stats.silentChunks,
      vocab_cards: stats.vocabCards,
      clear_chunks: stats.clearChunks,
      conf_high: stats.confBuckets[0],
      conf_mid: stats.confBuckets[1],
      conf_low: stats.confBuckets[2],
      conf_fail: stats.confBuckets[3],
      // Desktop only: whether and when its engine came up and first spoke.
      native_ready: nativeReadyAtRef.current !== null,
      ...deviceProfile(),
      first_transcript_ms: firstTranscriptMsRef.current,
      capture_mode: captureModeRef.current,
      native: !!getDemistNative(),
    }
    if (outcome.state === 'found') {
      capture('session_summary_shown', { ...props, terms_count: outcome.termsCount })
      setReviewTerms([...allSessionTermsRef.current])
      setReviewSessionId(sid)
    } else if (outcome.state === 'empty') {
      capture('session_summary_empty', props)
      setSessionSummary(outcome)
    } else if (outcome.state === 'failed') {
      capture('session_detection_failed', { ...props, reason: outcome.reason, last_failure: stats.lastFailure })
      // Also as an exception, so it lands in the error digest next to crashes
      // rather than only in an event breakdown someone has to go looking for.
      // A fixed message and counts: nothing from the lecture.
      reportError(`session_detection_failed:${outcome.reason}`, { ...props, last_failure: stats.lastFailure })
      setSessionSummary(outcome)
    } else if (outcome.state === 'skipped') {
      // Recordings under a minute used to send nothing, and they are most
      // first recordings: 68 of 180 on 2026-12-01 could not be told apart
      // into "it worked, they were trying it" and "nothing appeared". Counts
      // only, nothing from the lecture.
      capture('session_summary_skipped', { ...props, transcript_chars: currentTranscriptText().length, terms_count: allSessionTermsRef.current.length })
    }
    // A quick test that showed nothing is most people's first impression
    // (components/SampleLecture.tsx). Offered once, to people still trying
    // Demist out, and instead of the Pro nudge rather than on top of it.
    if (
      (outcome.state === 'skipped' || outcome.state === 'empty') && durationSec < 120 &&
      allSessionTermsRef.current.length === 0 && totalSessionCountRef.current <= 5 &&
      !localStorage.getItem('demist_sample_offered')
    ) {
      localStorage.setItem('demist_sample_offered', '1')
      if (outcome.state === 'empty') setSessionSummary(null)
      setSampleDue(true)
      capture('sample_lecture_offered', { state: outcome.state, duration_seconds: durationSec })
      return
    }
    // The proactive Pro nudge (see the note in stopRecording) only when no
    // summary sheet is about to open: every sheet above is modal, and two
    // modals fighting for the screen is worse than skipping this session.
    // totalSessionCountRef is refreshed by stopRecording's own queries, which
    // have had the detection wait above to land.
    if (
      outcome.state === 'skipped' &&
      !isPro && [2, 3].includes(totalSessionCountRef.current) &&
      !localStorage.getItem('demist_pro_nudge_shown')
    ) {
      localStorage.setItem('demist_pro_nudge_shown', '1')
      setPaywall('post_session_nudge')
    }
    if (await surveyEligible()) setSurveyDue(true)
  }

  // Strangers with 3+ lectures who have not answered. Fails CLOSED on any
  // read error: if we cannot tell whether someone is internal, or whether
  // they have already answered, asking again is the wrong default.
  const surveyEligible = async (): Promise<boolean> => {
    try { if (localStorage.getItem(SURVEY_DONE_KEY)) return false } catch { /* unreadable: check the database */ }
    const uid = userIdRef.current
    if (!uid) return false
    const sb = createClient()
    const [{ data: prof, error: profErr }, { count: answered, error: ansErr }, { count: lectures, error: lecErr }] = await Promise.all([
      sb.from('profiles').select('is_internal').eq('id', uid).maybeSingle(),
      sb.from('survey_responses').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('survey', SURVEY_ID),
      sb.from('sessions').select('id', { count: 'exact', head: true }).eq('user_id', uid),
    ])
    if (profErr || ansErr || lecErr) return false
    if (prof?.is_internal) return false
    return (answered ?? 0) === 0 && (lectures ?? 0) >= 3
  }

  const stopRecording = async (reason?: StopReason) => {
    // Why this recording ended, for the first-lecture report. Validated because
    // the dashboard's stop button can hand over its click event instead.
    const endReason: StopReason = typeof reason === 'string' && STOP_REASONS.includes(reason) ? reason : 'user_stop'
    const visibilityAtStop = typeof document !== 'undefined' ? document.visibilityState : 'unknown'
    // Read BEFORE clearing it: the recovery below must only run for a
    // recording that was genuinely live, not for the unmount-time and
    // beforeunload calls that also land here.
    const wasRecording = isActiveRef.current
    // Checked before anything else, and OUTSIDE the wasRecording branch below:
    // by the time a second click arrives isActiveRef is already false, so a
    // guard placed in that branch would never be reached and the whole teardown
    // would run a second time.
    if (stoppingRef.current) return
    isActiveRef.current = false
    // rewindRef stays: the last pieces are still being written down.
    pauseRef.current = null
    setVideoPaused(false)

    // Come out of the recording UI IMMEDIATELY.
    //
    // setIsRecording(false) used to sit near the bottom of this function,
    // behind the native session's flush (which deliberately waits for
    // in-flight segments), a possible session-row retry, a wake-lock release
    // and several database round trips. That is seconds of the stop button
    // still reading "stop" and the timer still counting after it was pressed,
    // so the only reasonable conclusion is that the click missed - and people
    // press it again. Reported as "I have to click stop twice".
    //
    // Nothing below needs the recording UI to still be on screen; the flush
    // carries on in the background and the transcript is already saved from it.
    if (wasRecording) {
      stoppingRef.current = true
      setIsRecording(false)
      setIsFinishing(true)
      // Never left on screen if anything below throws.
      setTimeout(() => setIsFinishing(false), 30_000)
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
    }
    // Invalidate any startNativeSession still waiting on the native worker, so
    // it abandons itself instead of attaching a capture graph after the user
    // has already stopped (see sessionEpochRef).
    sessionEpochRef.current++

    // Always stop the Whisper MediaRecorder loop
    if (chunkTimerRef.current) clearTimeout(chunkTimerRef.current)
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()

    speechModeRef.current = false
    hasInterimRef.current = false
    try { recognitionRef.current?.stop() } catch { /* ignore */ }
    recognitionRef.current = null

    // Native session flush: waits for in-flight segments so the final
    // utterance's text (via accumulateAndMaybeDetect, called synchronously
    // from onTranscript) is already in detectionBufferRef before the flush
    // check below runs.
    // Bounded (2026-11-29). stop() drains every segment still queued, and on a
    // slow laptop that backlog took over 15s for 1 in 10 stops and over a
    // minute for 15 of 226 (PostHog, 30 days), with nothing on screen. Now the
    // review appears after NATIVE_STOP_WAIT_MS at most; segments that finish
    // later still arrive through onTranscript, are detected as they come
    // (isActiveRef is false), and the transcript is saved again once the
    // drain completes (lateNativeFlush below).
    let lateNativeFlush: Promise<unknown> | null = null
    if (nativeSessionRef.current) {
      // Clear the ref even if stop() rejects (its stopSession call can time
      // out). Leaving a dead handle in place made the next startRecording
      // believe a session was still attached and try to stop it all over
      // again, and blocked this session from ever being replaced cleanly.
      const native = nativeSessionRef.current
      nativeSessionRef.current = null
      const stopped = native.stop().catch(e => console.error('[demist] stopping the native session failed:', e))
      const inTime = await Promise.race([
        stopped.then(() => true),
        new Promise<boolean>(r => setTimeout(() => r(false), NATIVE_STOP_WAIT_MS)),
      ])
      if (!inTime) {
        lateNativeFlush = stopped
        capture('native_stop_slow', { waited_ms: NATIVE_STOP_WAIT_MS })
      }
    }
    // The audio ends where the lecture did; keep() or discard() below decides
    // whether the file stays.
    const lectureAudio = lectureAudioRef.current
    lectureAudioRef.current = null
    if (lectureAudio) await lectureAudio.stop().catch(() => {})

    // A recording that started with no `sessions` row (see createSessionRow)
    // gets one here, now the network has had the length of a lecture to come
    // back. Everything downstream - the ended_at update, the transcript, the
    // terms, the summary - then behaves exactly as it does normally.
    if (!sessionIdRef.current && wasRecording) {
      const recovered = await createSessionRow(captureModeRef.current, 'recovery')
      if (recovered) {
        sessionIdRef.current = recovered
        console.warn('[demist] session row created on stop; saving the recording now')
        if (allSessionTermsRef.current.length) {
          // Unchecked until now, and it is the write that saves an entire
          // lecture's terms after the session row was recovered on stop. If
          // this fails the recording is lost at the last possible moment,
          // having survived everything else.
          const { data: saved, error: recoveredTermsErr } = await createClient().from('terms').insert(
            allSessionTermsRef.current.map(t => ({
              user_id: userIdRef.current,
              session_id: recovered,
              term: t.term,
              definition: t.definition,
              subject: sessionSubjectRef.current || profileRef.current?.course,
            })),
          ).select('id, term')
          // Give the review sheet the real ids, so ticking a card to keep it
          // updates the row that was just written rather than nothing at all.
          reportWriteFailure('terms.recovered_on_stop', recoveredTermsErr, { count: allSessionTermsRef.current.length })
          const idByTerm = Object.fromEntries((saved ?? []).map((s: { id: string; term: string }) => [s.term.toLowerCase(), s.id]))
          allSessionTermsRef.current = allSessionTermsRef.current.map(t => ({ ...t, dbId: idByTerm[t.term.toLowerCase()] }))
        }
        setSessionSyncWarning(null)
      } else {
        setSessionSyncWarning('Demist could not reach your account, so this session could not be saved. The transcript is still on screen; copy anything you need before leaving this page.')
      }
    }

    // Flush any text waiting for the 10s detect-terms window so terms from the
    // final seconds of the lecture aren't lost.
    if (detectionBufferRef.current.trim() && sessionIdRef.current) {
      const toDetect = detectionBufferRef.current
      const context = recentContextRef.current
      detectionBufferRef.current = ''
      lastDetectionTimeRef.current = Date.now()
      const flushSid = sessionIdRef.current
      trackDetection(createClient().auth.getSession().then(({ data: { session } }) => {
        const token = session?.access_token
        if (token) return runDetection(toDetect, flushSid, token, context).catch(e => console.error('runDetection error:', e))
      }).catch(e => console.error('detect-terms auth lookup failed:', e)))
    }

    if (nativeWatchdogRef.current) { clearTimeout(nativeWatchdogRef.current); nativeWatchdogRef.current = null }
    stickyWarningRef.current = null
    setSystemAudioSilent(false)
    // Release the Web Lock so Chrome can resume normal background throttling
    webLockReleaseRef.current?.()
    webLockReleaseRef.current = null
    visibilityCleanupRef.current?.()
    visibilityCleanupRef.current = null

    // Let the screen lock again now that recording has stopped
    await releaseWakeLock()

    // Usually already cleared at the top; harmless for the unmount and
    // beforeunload paths, which skip that branch.
    if (timerRef.current) clearInterval(timerRef.current)
    audioProcessingCtxRef.current?.close()
    audioProcessingCtxRef.current = null
    vizAnalyserRef.current = null
    processedStreamRef.current = null
    micSourceRef.current = null
    streamRef.current?.getTracks().forEach(t => t.stop())
    const sid = sessionIdRef.current
    if (sid && unsavedMarksRef.current.length) {
      const pending = unsavedMarksRef.current
      unsavedMarksRef.current = []
      await saveLostMarks(sid, pending)
    }
    if (sid) {
      const supabase = createClient()
      // 12 of 61 sessions had a null ended_at, which makes a lecture look like
      // it is still running and breaks every duration calculation downstream.
      const endedAt = new Date().toISOString()
      const { error: endErr } = await retryWrite(() => supabase.from('sessions').update({ ended_at: endedAt }).eq('id', sid))
      reportWriteFailure('session.ended_at', endErr)
    }
    setRecordingWarning(null)
    setCapturedTabTitle(null)
    setLiveSessionId(null)
    // The microphone is released and the session is closed, so a new recording
    // is allowed again. Everything after this point is bookkeeping.
    stoppingRef.current = false
    window.postMessage({ source: 'demist', type: 'recording-stopped' }, window.location.origin)
    capture('recording_stopped', { duration_seconds: elapsed, late_native_flush: !!lateNativeFlush, end_reason: endReason, visibility_at_stop: visibilityAtStop })
    if (wasRecording) void summariseSession(sid).finally(() => setIsFinishing(false))
    else setIsFinishing(false)
    // The last segments of a slow stop: save the transcript again once they
    // are in, and detect any text they left in the buffer.
    if (lateNativeFlush && sid) {
      void lateNativeFlush.then(async () => {
        await persistTranscript(sid)
        if (detectionBufferRef.current.trim()) {
          const toDetect = detectionBufferRef.current
          detectionBufferRef.current = ''
          const { data: { session } } = await createClient().auth.getSession()
          if (session?.access_token) await runDetection(toDetect, sid, session.access_token, recentContextRef.current).catch(e => console.error('late runDetection error:', e))
        }
        capture('native_stop_late_done', {})
      })
    }

    const supabase = createClient()
    const now = new Date()
    const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()
    const [
      { data: allTerms },
      { data: sessionDays },
      { count: dueReviewCount },
      { count: newCardCount },
    ] = await Promise.all([
      supabase.from('terms').select('term, known, created_at').eq('user_id', userIdRef.current!),
      supabase.from('sessions').select('started_at').eq('user_id', userIdRef.current!).order('started_at', { ascending: false }),
      supabase.from('terms').select('id', { count: 'exact', head: true }).eq('user_id', userIdRef.current!).eq('known', false).gt('sm2_review_count', 0).lte('sm2_due_at', now.toISOString()),
      supabase.from('terms').select('id', { count: 'exact', head: true }).eq('user_id', userIdRef.current!).eq('known', false).eq('sm2_review_count', 0),
    ])
    // Fresh from the database, so the next lecture checks against the glossary
    // as it is now (other devices, deletions, words marked known).
    if (allTerms) loadGlossaryKeys(allTerms)
    const termsThisWeek = (allTerms ?? []).filter(t => t.created_at >= weekAgo).length
    const streak = calculateStreak((sessionDays ?? []).map((s: { started_at: string }) => s.started_at))
    const dueFlashcards = (dueReviewCount ?? 0) + Math.min(15, newCardCount ?? 0)
    setStats({ streak, termsThisWeek, dueFlashcards })

    const [{ data: sessionsRaw }, { count: newTotal }] = await Promise.all([
      // Same history window as the mount-time load; without it, stopping a
      // recording briefly showed a free user their locked lectures here.
      (limits.historyDays == null
        ? supabase.from('sessions').select('id, name, subject, started_at, ended_at, synopsis, transcript, capture_mode')
          .eq('user_id', userIdRef.current!).order('started_at', { ascending: false }).limit(5)
        : supabase.from('sessions').select('id, name, subject, started_at, ended_at, synopsis, transcript, capture_mode')
          .eq('user_id', userIdRef.current!).gte('started_at', new Date(Date.now() - limits.historyDays * 86400000).toISOString())
          .order('started_at', { ascending: false }).limit(5)),
      supabase.from('sessions').select('id', { count: 'exact', head: true }).eq('user_id', userIdRef.current!).or('source.is.null,source.neq.shared_copy'),
    ])
    totalSessionCountRef.current = newTotal ?? totalSessionCountRef.current
    // The first and second REAL lecture (5 minutes or more), which is what the
    // funnel is judged on. Tests of a few seconds are most first recordings.
    if (wasRecording && elapsed >= 300) {
      const { data: past, error: pastErr } = await supabase.from('sessions').select('started_at, ended_at')
        .eq('user_id', userIdRef.current!).eq('source', 'live').not('ended_at', 'is', null).order('started_at', { ascending: true }).limit(60)
      const real = (past ?? []).filter((s: { started_at: string; ended_at: string }) => Date.parse(s.ended_at) - Date.parse(s.started_at) >= 300_000).length
      if (!pastErr && (real === 1 || real === 2)) capture(real === 1 ? 'first_lecture_completed' : 'second_lecture_completed', { duration_seconds: elapsed, capture_mode: captureModeRef.current })
    }
    // The count the user is shown has to move when the count it describes
    // does. Without this the trial counter was only ever correct until the
    // first recording of a page load.
    setWebTrialRemaining(trialRemaining(totalSessionCountRef.current, webTrialExemptRef.current || webUnlimitedRef.current))
    // Proactive Pro nudge: after the user's 2nd or 3rd session ever, not
    // gated behind hitting an actual limit like every other paywall trigger
    // - by then they've had a real chance to feel the value (a first session
    // alone doesn't show it), which is the whole point per the P2 brief.
    // Same trigger on every platform (web, Mac, Windows) deliberately - Pro
    // itself isn't a web-only concern, only the separate web-trial
    // recording cap is (see webTrial.ts). Once-ever via localStorage rather
    // than re-showing at both session 2 AND 3, or every session after.
    //
    // Skipped when this session detected any terms: SessionReview is about
    // to render (below), and stacking it under a second modal fighting for
    // the same screen is worse than occasionally missing this exact session
    // count - it just tries again, unmarked, next time the count matches.
    // (The check itself now lives in summariseSession, which knows whether a
    // summary sheet is about to take the screen; see the note there.)
    if (sessionsRaw?.length) {
      const ids = sessionsRaw.map((s: { id: string }) => s.id)
      const { data: termRows } = await supabase.from('terms').select('session_id').in('session_id', ids)
      const countMap: Record<string, number> = {}
      for (const r of termRows ?? []) countMap[r.session_id] = (countMap[r.session_id] ?? 0) + 1
      const tc = totalSessionCountRef.current
      setRecentSessions(sessionsRaw.map((s: { id: string; name?: string | null; subject?: string | null; started_at: string; ended_at: string | null; synopsis?: string | null; transcript?: string | null; capture_mode?: string | null }, i: number) => ({ id: s.id, name: s.name ?? null, subject: s.subject ?? null, started_at: s.started_at, ended_at: s.ended_at, termCount: countMap[s.id] ?? 0, sessionNumber: tc - i, synopsis: s.synopsis ?? null, transcript: s.transcript ?? null, capture_mode: s.capture_mode ?? null, expanded: false })))
    }

    if (sid) {
      const capturedSid = sid
      const capturedSubject = sessionSubjectRef.current || profileRef.current?.course
      const capturedGlossary = [...sessionGlossary]
      // Tells summarize-session which language to write in, instead of it
      // guessing from terms that may all be names (null until detected).
      const capturedLang = lectureLangRef.current ?? undefined
      const capturedMode = captureModeRef.current
      const capturedTranslation = translatedSentences.filter(Boolean).join(' ')
      const capturedTranslateLang = profileRef.current?.translate_to || null
      // Immediately, not in six seconds. The deferred block below still runs
      // and still has the last word (it picks up trailing segments that land
      // after stop, plus the translation and synopsis), but it is no longer
      // the first opportunity to persist anything: by this point the bulk of
      // the lecture is already saved, so a user who closes the laptop the
      // second they stop keeps their transcript instead of losing all of it.
      await persistTranscript(capturedSid)
      setTimeout(async () => {
        try {
          const sb = createClient()

          // Mic mode requires lecturer consent OR a declared support need before storing transcript or summary
          if (capturedMode === 'microphone') {
            const supportNeed = profileRef.current?.support_need
            const eligibleBySupportNeed = !!supportNeed && supportNeed !== 'none'
            if (!eligibleBySupportNeed) {
              // Case/whitespace-insensitive: module_name is free text the user
              // typed once in Settings, capturedSubject is free text typed
              // (or defaulted) per session, exact .eq() meant "Chemistry" and
              // "chemistry" (or a stray trailing space) silently never
              // matched, blocking a genuinely-consented user's summary with
              // no indication why. ilike is case-insensitive; escaping % and
              // _ keeps it an exact match rather than a wildcard search.
              const { data: consent } = await sb
                .from('lecturer_consents')
                .select('id')
                .ilike('module_name', (capturedSubject ?? '').trim().replace(/[%_]/g, c => '\\' + c))
                .maybeSingle()
              if (!consent) {
                await sb.from('transcript_chunks').delete().eq('session_id', capturedSid)
                await lectureAudio?.discard('no_consent')
                return
              }
            }
          }
          // Allowed to keep the transcript, so allowed to keep the audio.
          if (lectureAudio) await lectureAudio.keep(capturedSid)

          const whisperTx = transcriptRef.current.trim()
          const speechTx = webSpeechFinalRef.current.trim()
          const tx = speechTx.length > whisperTx.length ? speechTx : whisperTx
          if (tx) {
            const { error: txErr } = await retryWrite(() => sb.from('sessions').update({
              transcript: tx,
              transcript_translation: capturedTranslation || null,
              translation_lang: capturedTranslation ? capturedTranslateLang : null,
            }).eq('id', capturedSid))
            // This write had no error check at all, and the optimistic
            // setRecentSessions below ran regardless - so a failed transcript
            // save rendered as a saved one. 29 of 61 sessions in the first
            // half of September had no transcript; this is the most likely
            // place they went.
            if (reportWriteFailure('session.transcript', txErr, { chars: tx.length })) {
              setSessionSyncWarning('Your transcript could not be saved. It is still on screen, so copy anything you need before leaving this page.')
            } else {
              setRecentSessions(prev => prev.map(s => s.id === capturedSid ? { ...s, transcript: tx } : s))
              // Only once the transcript is saved, which is also the moment
              // it is certain it may be. Not awaited: it can take minutes on
              // the desktop app, and the summary below must not wait for it.
              void autoNotes(capturedSid, tx, capturedLang).then(resumeUnfinishedNotes)
            }
          }
          // Eligibility (above) already passed by this point either way.
          // On-device when available, so the synopsis never leaves the
          // machine via OpenAI; cloud edge function otherwise (browser/PWA).
          const native = getDemistNative()
          if (native) {
            const synopsis = await native.summarize(capturedGlossary.map(t => ({ term: t.term, definition: t.definition })), capturedSubject)
            if (synopsis) {
              const { error: synErr } = await retryWrite(() => sb.from('sessions').update({ synopsis }).eq('id', capturedSid))
              reportWriteFailure('session.synopsis_native', synErr)
              setRecentSessions(prev => prev.map(s => s.id === capturedSid ? { ...s, synopsis } : s))
            }
          } else {
            const { data } = await sb.functions.invoke('summarize-session', {
              body: { session_id: capturedSid, subject: capturedSubject, terms: capturedGlossary, lecture_language: capturedLang },
            })
            if (data?.ok && data?.synopsis) {
              setRecentSessions(prev => prev.map(s => s.id === capturedSid ? { ...s, synopsis: data.synopsis } : s))
            }
          }
        } catch (e) {
          console.error('post-session error:', e)
          setSessionFailIds(prev => new Set(prev).add(capturedSid))
        } finally {
          // No-op once kept; otherwise the file must not outlive the decision.
          await lectureAudio?.discard('not_kept')
        }
      }, 6000)
    } else if (lectureAudio) {
      // No lecture row to attach it to.
      void lectureAudio.discard('no_session')
    }
  }

  const dismissTerm = (id: string) => {
    const timer = cardTimersRef.current.get(id)
    if (timer) { clearTimeout(timer); cardTimersRef.current.delete(id) }
    setLiveTerms(prev => prev.map(t => t.id === id ? { ...t, dismissing: true } : t))
    setTimeout(() => setLiveTerms(prev => prev.filter(t => t.id !== id)), 380)
  }

  const markKnown = async (liveTerm: LiveTerm) => {
    dismissTerm(liveTerm.id)
    const key = liveTerm.term.toLowerCase()
    knownTermsRef.current.add(key)
    if (liveTerm.dbId) {
      const supabase = createClient()
      const { error: knownErr } = await supabase.from('terms').update({ known: true }).eq('id', liveTerm.dbId)
      reportWriteFailure('term.mark_known_live', knownErr)
    }
  }

  const maybeGenerateOnDashboard = async (s: RecentSession) => {
    if (s.synopsis || !s.terms?.length) return
    if (sessionSummarizingRef.current.has(s.id)) return
    if (limits.summariesPerWeek != null) {
      const supabase = createClient()
      const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
      const { count } = await supabase
        .from('sessions')
        .select('id', { count: 'exact', head: true })
        .not('synopsis', 'is', null)
        .gte('started_at', weekAgo)
      if ((count ?? 0) >= limits.summariesPerWeek) { setPaywall('summary_cap'); return }
    }
    sessionSummarizingRef.current.add(s.id)
    setSessionGenIds(prev => new Set(prev).add(s.id))
    setSessionFailIds(prev => { const next = new Set(prev); next.delete(s.id); return next })
    let succeeded = false
    let reason: string | undefined
    try {
      const native = getDemistNative()
      if (native) {
        // On-device: no edge function in the loop, so this replicates the
        // same mic-mode eligibility gate summarize-session enforces
        // server-side (see lib/summaryEligibility.ts) before ever running
        // the local model.
        if (!s.capture_mode || s.capture_mode === 'microphone') {
          const eligible = await isEligibleForSummary(s.subject, profileRef.current?.support_need)
          if (!eligible) { reason = 'not_eligible'; return }
        }
        const synopsis = await native.summarize(s.terms.map(t => ({ term: t.term, definition: t.definition })), s.subject)
        if (synopsis) {
          const { error: synErr2 } = await createClient().from('sessions').update({ synopsis }).eq('id', s.id)
      reportWriteFailure('session.synopsis_retry', synErr2)
          setRecentSessions(prev => prev.map(x => x.id === s.id ? { ...x, synopsis } : x))
          succeeded = true
        }
        return
      }
      const supabase = createClient()
      // s.subject (this session's own subject), not profileRef.current?.course
      // (the user's general course/major): using the wrong one here used to
      // both give the AI the wrong context and, more importantly, could feed
      // the wrong string into the server's lecturer-consent module_name
      // match, silently failing eligibility for a genuinely consented user.
      const { data, error } = await supabase.functions.invoke('summarize-session', {
        body: { session_id: s.id, subject: s.subject, terms: s.terms },
      })
      reason = data?.reason
      if (!error && data?.ok && data?.synopsis) {
        setRecentSessions(prev => prev.map(x => x.id === s.id ? { ...x, synopsis: data.synopsis } : x))
        succeeded = true
      }
    } catch (e) {
      console.error('dashboard summarize error:', e)
    } finally {
      sessionSummarizingRef.current.delete(s.id)
      setSessionGenIds(prev => { const next = new Set(prev); next.delete(s.id); return next })
      if (!succeeded) {
        setSessionFailIds(prev => new Set(prev).add(s.id))
        setSessionFailReasons(prev => ({ ...prev, [s.id]: reason ?? '' }))
      }
    }
  }

  const retrySessionSummarize = (s: RecentSession) => {
    sessionSummarizingRef.current.delete(s.id)
    setSessionFailIds(prev => { const next = new Set(prev); next.delete(s.id); return next })
    maybeGenerateOnDashboard(s)
  }

  const toggleExpandSession = async (id: string) => {
    const target = recentSessions.find(s => s.id === id)
    if (!target) return
    if (target.expanded) {
      setRecentSessions(prev => prev.map(s => s.id === id ? { ...s, expanded: false } : s))
      return
    }
    if (target.terms !== undefined) {
      setRecentSessions(prev => prev.map(s => s.id === id ? { ...s, expanded: true } : s))
      maybeGenerateOnDashboard(target)
      return
    }
    setSessionTermLoading(id)
    const supabase = createClient()
    const { data } = await supabase
      .from('terms').select('id, term, definition, known')
      .eq('session_id', id).order('created_at', { ascending: true })
    const terms = (data ?? []) as SessionTerm[]
    setRecentSessions(prev => prev.map(s => s.id === id ? { ...s, terms, expanded: true } : s))
    setSessionTermLoading(null)
    maybeGenerateOnDashboard({ ...target, terms })
  }

  const saveLostMarks = async (sessionId: string, marks: LostMark[]) => {
    const { error } = await createClient().from('session_marks').insert(marks.map(m => ({
      session_id: sessionId,
      user_id: userIdRef.current,
      at_ms: Math.round(m.atMs),
      transcript_offset: m.transcriptOffset,
    })))
    // Until migration 042 is applied the table does not exist. That is a
    // known state, not a failure worth an alert on every press.
    if (error && (error.code === 'PGRST205' || error.code === '42P01')) {
      console.warn('[demist] session_marks table missing; apply migration 042 to keep lost-moment marks')
      return
    }
    reportWriteFailure('session_marks.insert', error, { count: marks.length })
  }

  // "I'm lost": never blocks, never asks anything, can be pressed again and
  // again. The student is already struggling; the button's only job is to
  // remember the moment so they can come back to it.
  const markLost = () => {
    if (!isActiveRef.current) return
    const mark: LostMark = {
      atMs: Date.now() - recordingStartedAtRef.current,
      transcriptOffset: currentTranscriptText().length,
    }
    lostMarksRef.current = [...lostMarksRef.current, mark]
    setLostMarks(lostMarksRef.current)
    capture('lost_marked', { count: lostMarksRef.current.length, minute: Math.floor(mark.atMs / 60000) })
    const sid = sessionIdRef.current
    if (sid) void saveLostMarks(sid, [mark])
    else unsavedMarksRef.current.push(mark)
  }

  // Coming back to Demist after a while: check the engine again before the
  // student records. Windows trims and throttles a hidden app's model, which
  // is when most slow starts happened (window_visible false on the events).
  useEffect(() => {
    if (!nativeModelsReady || !engineCheckSupported()) return
    const onReturn = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastEngineCheckRef.current < 45_000) return
      void checkEngine('return')
    }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => { window.removeEventListener('focus', onReturn); document.removeEventListener('visibilitychange', onReturn) }
  }, [nativeModelsReady])

  startRecordingRef.current = startRecording
  stopRecordingRef.current = stopRecording

  // A first lecture in a room recorded with System audio hears nothing (13
  // people by 2026-12-01). One tap restarts the same lecture on the
  // microphone; the silent attempt is logged as source_switch.
  const switchToMicrophone = () => {
    capture('switched_to_microphone', { secs_in: Math.round((Date.now() - recordingStartedAtRef.current) / 1000) })
    setCaptureMode('microphone')
    void stopRecordingRef.current('source_switch').then(() => startRecordingRef.current('microphone'))
  }

  const value: RecordingSessionValue = {
    loading, isRecording, isFinishing, elapsed, liveTerms, setLiveTerms, sessionGlossary, profile, setProfile, stats,
    recentSessions, setRecentSessions, sessionGenIds, sessionFailIds, sessionFailReasons, sessionTermLoading,
    recordingError, recordingWarning, videoPaused, systemAudioSilent, switchToMicrophone, sessionSyncWarning, modelWarning, staleShellWarning, wakeLockUnsupported, captureMode, setCaptureMode, capturedTabTitle,
    sentences, translatedSentences, liveSessionId, reviewTerms, setReviewTerms, sessionSummary, setSessionSummary, surveyDue, setSurveyDue, sampleDue, setSampleDue, reviewSessionId, sessionSubject, setSessionSubject,
    sessionSubjectRef, recentSubjects, addRecentSubject, paywall, setPaywall,
    webTrialBlocked, setWebTrialBlocked, webTrialRemaining, webLectureCapped, browserLimits, localTranslate, localTranslateUsable, liveTranslateAvailable, translationReady,
    nativeModelsReady, engineCheckSince, nativeModelProgress, nativeModelsError, retryNativeModelPreload,
    vizAnalyserRef, chunkPeakRef, startRecording, stopRecording, dismissTerm, pinTerm, markKnown,
    maybeGenerateOnDashboard, retrySessionSummarize, toggleExpandSession, lostMarks, markLost,
  }

  return <RecordingSessionContext.Provider value={value}>{children}</RecordingSessionContext.Provider>
}

export function useRecordingSession(): RecordingSessionValue {
  const ctx = useContext(RecordingSessionContext)
  if (!ctx) throw new Error('useRecordingSession must be used within RecordingSessionProvider')
  return ctx
}
