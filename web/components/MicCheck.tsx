'use client'

// Restored 2026-09: this existed from 2026-06-12 until 2026-07-07, when it
// was removed in the same commit as an unrelated lecturer-consent gate
// during a broader compliance-flow rollback - collateral damage, not a
// decision made on the audio check's own merits. Brought back WITHOUT the
// per-subject acknowledgment step the 2026-07-02 "compliance changes" commit
// had bolted onto it: just the level check.
//
// Real motivation for bringing it back: PostHog data showed roughly a third
// of users who finish onboarding never start a first recording, and the
// getUserMedia failure path (permission denied, no device, device busy) had
// been a silent alert() with no analytics - fixed separately, but that fix
// only shows a good message AFTER the real session has already tried and
// failed to start. This surfaces the same failure earlier and gentler: a
// deliberate, low-stakes moment to grant mic access and see it's working,
// before any session/recording state exists to unwind if it goes wrong.
//
// mic_acknowledgments re-added 2026-09-11, deliberately NOT as a gate this
// time: explicit product decision was Terms of Service covers the legal
// responsibility (see app/terms/page.tsx's "Acceptable use" section - you
// obtaining consent from anyone you record is yours, not Demist's, to get),
// and this only needs to surface a reminder at a sensible moment and leave a
// real record that it was shown, not block anyone. Shown once per subject
// (matches the table's existing (user_id, subject) key from migration 016)
// rather than once per account: getting one lecturer's OK doesn't cover a
// different course with a different lecturer, so re-surfacing per subject is
// the right granularity, not leftover friction.
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture, reportWriteFailure } from '@/lib/analytics'
import { ConsentModal } from '@/components/ConsentUnlock'
import { GUIDE_SENTENCE } from '@/components/FirstRecordingGuide'
import { engineCheckSupported, transcribeTestRecording, SETUP_TEST_KEY } from '@/lib/engineCheck'

// First recording only (decided 2026-12-01): ask where the lecture is, then
// have the student say one sentence and, in the desktop app, show what Demist
// heard. Skippable at every step. 13 students had picked System audio in a
// lecture room, and most first recordings were short tests that looked broken.

type CheckState = 'sampling' | 'good' | 'quiet' | 'error'

interface Props {
  subject: string
  // The module the recording will be saved under when subject is empty
  // (profile.course), and whether this student keeps transcripts already.
  course?: string | null
  supportNeed?: string | null
  onSubject: (subject: string) => void
  onStart: () => void
  onCancel: () => void
  // First recording: show the setup steps. onUseSystemAudio starts the
  // lecture with System audio (desktop) or tab capture (browser) instead.
  firstTime?: boolean
  onUseSystemAudio?: () => void
}

const SAMPLE_MS = 3000
// Long enough to say the guide sentence at a normal pace.
const SETUP_SAMPLE_MS = 7000

export function MicCheck({ subject, course, supportNeed, onSubject, onStart, onCancel, firstTime = false, onUseSystemAudio }: Props) {
  const [step, setStep] = useState<'where' | 'test'>(firstTime ? 'where' : 'test')
  const hearTest = firstTime && engineCheckSupported()
  // What Demist transcribed from the test: null not run, 'checking', or text.
  const [heard, setHeard] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const markSetupDone = (how: string) => {
    if (!firstTime) return
    localStorage.setItem(SETUP_TEST_KEY, '1')
    capture('setup_test_done', { how, heard_words: !!(heard && heard !== 'checking') })
  }
  // ── Permission to keep the lecture (2026-11-24) ──
  // The RULE is unchanged: without a declared support need, a microphone
  // lecture is kept only for a module the student has recorded permission
  // for. What changed is that they are asked. Before this, all 15 of these
  // students' lectures over five minutes ended with no transcript, no summary
  // and no notes, and the only way to record permission was a form in
  // Profile that nobody had used since September.
  // Still not a gate: "just explain words" starts the recording as before.
  const module = (subject || course || '').trim()
  const [permission, setPermission] = useState<'unknown' | 'has' | 'ask'>('unknown')
  const [moduleName, setModuleName] = useState(module)
  const [savingPermission, setSavingPermission] = useState(false)
  const [permissionError, setPermissionError] = useState<string | null>(null)
  const [showHow, setShowHow] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (supportNeed && supportNeed !== 'none') { setPermission('has'); return }
    if (!module) { setPermission('ask'); return }
    createClient().from('lecturer_consents').select('id')
      // The same match the end of the lecture uses (recordingSession.tsx).
      .ilike('module_name', module.replace(/[%_]/g, c => '\\' + c)).limit(1)
      .then(({ data, error }) => { if (!cancelled) setPermission(error ? 'has' : data?.length ? 'has' : 'ask') })
    return () => { cancelled = true }
  }, [module, supportNeed])

  const confirmPermission = async () => {
    const name = moduleName.trim()
    if (!name) { setPermissionError('Add the module name first.'); return }
    setSavingPermission(true)
    setPermissionError(null)
    const sb = createClient()
    const { data: { session } } = await sb.auth.getSession()
    const { error } = session?.user
      ? await sb.from('lecturer_consents').upsert({
        user_id: session.user.id, module_name: name, notes: 'Confirmed before recording', granted_at: new Date().toISOString(),
      }, { onConflict: 'user_id,module_name' })
      : { error: { code: 'no_session', message: 'not signed in' } }
    setSavingPermission(false)
    // Never claim permission was recorded unless the row is there: the end of
    // the lecture checks the row, not this sheet.
    if (reportWriteFailure('consent.grant', error)) { setPermissionError('That could not be saved. Try again, or record without keeping the transcript.'); return }
    capture('consent_granted', { source: 'mic_check' })
    if (name !== subject) onSubject(name)
    handleStart()
  }
  const justWords = () => { capture('consent_skipped', { source: 'mic_check' }); handleStart() }

  const [checkState, setCheckState] = useState<CheckState>('sampling')
  const [bars, setBars] = useState<number[]>(Array(7).fill(0))
  const ctxRef = useRef<AudioContext | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number>(0)
  // null while unknown (still checking), then true/false. Starts unknown so
  // the reminder doesn't flash on screen for the common case (already
  // acknowledged this subject) before the check resolves.
  const [needsAck, setNeedsAck] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    createClient()
      .from('mic_acknowledgments')
      .select('user_id')
      .eq('subject', subject || '')
      .maybeSingle()
      .then(({ data, error }) => { if (!cancelled) setNeedsAck(error ? true : !data) })
    return () => { cancelled = true }
  }, [subject])

  const handleStart = () => {
    if (needsAck) {
      // Fire-and-forget: the point is a timestamped record that the
      // reminder was on screen when they proceeded, not a gate blocking
      // recording on a network round trip. onConflict makes a double-click
      // (e.g. Skip check clicked twice) harmless rather than an error.
      const sb = createClient()
      sb.auth.getSession().then(({ data: { session } }) => {
        if (!session?.user) return
        // Plain insert, NOT upsert. This used to upsert with
        // onConflict:'user_id,subject', which PostgREST issues as
        // INSERT ... ON CONFLICT DO UPDATE - and that needs UPDATE on the
        // table, which migration 016 deliberately never granted (it grants
        // SELECT/INSERT/DELETE only). So every single acknowledgment since
        // this shipped failed with 42501 permission denied, silently: the
        // handler below logs to a console nobody reads in production, and
        // the table sat at zero rows under real mic-mode usage.
        //
        // Insert is also the semantically right operation. These rows are an
        // append-only record of "the reminder was on screen when they
        // proceeded" - an upsert would overwrite acknowledged_at on a repeat,
        // destroying the timestamp of the FIRST acknowledgment, which is the
        // one that actually matters. 23505 (unique_violation) means they've
        // already acknowledged this subject, which is a success, not an error.
        sb.from('mic_acknowledgments')
          .insert({ user_id: session.user.id, subject: subject || '' })
          .then(({ error }) => {
            // Reported, not just logged: the 42501 above went unnoticed for
            // weeks because a console in a user's browser is where it went.
            if (error && error.code !== '23505') reportWriteFailure('mic_acknowledgments.insert', error)
          })
      })
    }
    markSetupDone('started')
    onStart()
  }

  useEffect(() => {
    if (step !== 'test') return
    let cancelled = false
    const sampleMs = firstTime ? SETUP_SAMPLE_MS : SAMPLE_MS
    let recorder: MediaRecorder | null = null
    const chunks: Blob[] = []

    const run = async () => {
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      } catch {
        if (!cancelled) setCheckState('error')
        return
      }
      if (cancelled) { stream.getTracks().forEach(t => t.stop()); return }

      streamRef.current = stream
      const ctx = new AudioContext()
      ctxRef.current = ctx
      const src = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.7
      src.connect(analyser)
      if (hearTest && typeof MediaRecorder !== 'undefined') {
        recorder = new MediaRecorder(stream)
        recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
        recorder.onstop = () => {
          if (cancelled || !chunks.length) return
          setHeard('checking')
          transcribeTestRecording(new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }))
            .then(text => { if (!cancelled) { setHeard(text ?? ''); capture('setup_test_heard', { words: (text ?? '').split(/\s+/).filter(Boolean).length }) } })
            .catch(() => { if (!cancelled) setHeard('') })
        }
        recorder.start()
      }

      const data = new Uint8Array(analyser.frequencyBinCount)
      const samples: number[] = []
      const started = Date.now()

      const tick = () => {
        analyser.getByteTimeDomainData(data)
        let sum = 0
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128
          sum += v * v
        }
        const rms = Math.sqrt(sum / data.length)
        samples.push(rms)

        analyser.getByteFrequencyData(data)
        const step = Math.floor(data.length / 7)
        setBars(Array.from({ length: 7 }, (_, i) => data[i * step] / 255))

        const elapsed = Date.now() - started
        if (elapsed < sampleMs) {
          rafRef.current = requestAnimationFrame(tick)
        } else {
          const avg = samples.reduce((a, b) => a + b, 0) / samples.length
          if (!cancelled) {
            setCheckState(avg < 0.003 ? 'quiet' : 'good')
          }
          if (recorder && recorder.state !== 'inactive') recorder.stop()
          ctx.close()
          stream.getTracks().forEach(t => t.stop())
          ctxRef.current = null
          streamRef.current = null
        }
      }
      rafRef.current = requestAnimationFrame(tick)
    }

    run()

    return () => {
      cancelled = true
      cancelAnimationFrame(rafRef.current)
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      ctxRef.current?.close()
      streamRef.current?.getTracks().forEach(t => t.stop())
    }
  }, [step, attempt])

  const done = checkState !== 'sampling'
  const retryTest = () => { setHeard(null); setCheckState('sampling'); setAttempt(a => a + 1) }

  if (step === 'where') {
    const choice = 'w-full text-left rounded-2xl border dark:border-white/[0.10] border-black/[0.12] dark:bg-white/[0.03] bg-[#F8F6FB] px-4 py-3.5 hover:border-brand-500/50 transition-colors'
    return (
      <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:px-4 bg-black/30" style={{ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}>
        <div className="w-full max-w-sm dark:bg-[#181121] bg-[#FFFFFF] border dark:border-white/[0.08] border-black/[0.10] rounded-t-[24px] sm:rounded-[24px] shadow-2xl px-6 py-7 max-h-[94dvh] overflow-y-auto animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>
          <p className="text-[10px] font-bold tracking-[0.18em] uppercase dark:text-brand-400/70 text-brand-700/80 mb-1.5">{'Before your first lecture'}</p>
          <p className="text-[18px] font-bold dark:text-white text-gray-900 mb-4">{'Where is your lecture?'}</p>
          <div className="space-y-2.5">
            <button className={choice} onClick={() => { capture('setup_test_where', { where: 'room' }); setStep('test') }}>
              <p className="text-[14px] font-semibold dark:text-white text-gray-900">{'In this room'}</p>
              <p className="text-[12px] dark:text-white/60 text-gray-600 mt-0.5">{'Your lecturer is speaking where you are. Demist listens through your microphone.'}</p>
            </button>
            {onUseSystemAudio && (
              <button className={choice} onClick={() => { capture('setup_test_where', { where: 'computer' }); markSetupDone('system_audio'); onUseSystemAudio() }}>
                <p className="text-[14px] font-semibold dark:text-white text-gray-900">{'Playing on this computer'}</p>
                <p className="text-[12px] dark:text-white/60 text-gray-600 mt-0.5">{'An online lecture or a recording, for example on Teams, Zoom or Panopto.'}</p>
              </button>
            )}
          </div>
          <div className="flex gap-2 mt-5">
            <button onClick={onCancel} className="flex-1 py-3 rounded-2xl dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.12] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all">Cancel</button>
            <button onClick={() => { markSetupDone('skipped'); onStart() }} className="flex-1 py-3 rounded-2xl dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.12] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all">{'Skip, my lecture is starting'}</button>
          </div>
        </div>
      </div>
    )
  }

  // First recording: the result of the hear test decides the heading.
  const heardWords = !!heard && heard !== 'checking'
  const title = firstTime && hearTest && done && checkState !== 'error'
    ? heard === 'checking' || heard === null ? 'Checking what Demist heard…' : heardWords ? 'It works' : "Demist didn't catch that"
    : checkState === 'sampling' ? (firstTime ? 'Say this out loud' : 'Checking your mic…') : checkState === 'good' ? "You're good to go" : checkState === 'quiet' ? 'Mic seems very quiet' : 'Mic access needed'

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:px-4 bg-black/30"
      style={{ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}
    >
      <div className="w-full max-w-sm dark:bg-[#181121] bg-[#FFFFFF] border dark:border-white/[0.08] border-black/[0.10] rounded-t-[24px] sm:rounded-[24px] shadow-2xl px-6 py-7 max-h-[94dvh] overflow-y-auto animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>

        <p className="text-[10px] font-bold tracking-[0.18em] uppercase dark:text-brand-400/70 text-brand-700/80 mb-1.5">{firstTime ? 'Before your first lecture' : 'Mic check'}</p>
        <p className="text-[18px] font-bold dark:text-white text-gray-900 mb-1">
          {title}
        </p>
        {firstTime && checkState === 'sampling' && (
          <p className="text-[15px] font-semibold dark:text-white text-gray-900 mb-3 leading-snug">&ldquo;{GUIDE_SENTENCE}&rdquo;</p>
        )}
        {firstTime && heardWords && (
          <p className="text-[13px] dark:text-white/70 text-gray-700 mb-3 leading-relaxed">{`Demist heard: "${heard}"`}</p>
        )}
        {firstTime && hearTest && done && heard === '' && (
          <button onClick={retryTest} className="text-[12px] font-medium text-brand-600 dark:text-brand-400 underline underline-offset-2 mb-3">{'Try again'}</button>
        )}
        <p className="text-[13px] dark:text-white/60 text-gray-600 mb-6 leading-relaxed">
          {checkState === 'sampling' ? (firstTime ? 'Read it at your normal speed, the way a lecturer would say it.' : 'Make some noise, clap or say something.') : checkState === 'good' ? 'Audio detected. Start recording when ready.' : checkState === 'quiet' ? 'Check your mic settings or move closer. You can still start recording.' : 'Allow microphone access in your browser to use Demist.'}
        </p>

        <div className="flex items-end justify-center gap-1.5 mb-6" style={{ height: '48px' }}>
          {bars.map((level, i) => {
            const height = done
              ? checkState === 'good' ? `${16 + i * 4}px` : '4px'
              : `${4 + level * 44}px`
            const color = done
              ? checkState === 'good'
                ? 'rgb(124, 98, 181)'
                : checkState === 'error'
                  ? 'rgb(239, 68, 68)'
                  : 'rgb(107, 114, 128)'
              : 'rgb(124, 98, 181)'
            return (
              <div
                key={i}
                className="w-[6px] rounded-full transition-all duration-200"
                style={{ height, backgroundColor: color, willChange: 'height' }}
              />
            )
          })}
        </div>

        {done && (
          <div className="flex justify-center mb-5">
            {checkState === 'good' && (
              <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="rgb(52,211,153)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
            )}
            {checkState === 'quiet' && (
              <div className="w-10 h-10 rounded-full bg-brand-500/10 border border-brand-500/30 flex items-center justify-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="rgb(124,98,181)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </div>
            )}
            {checkState === 'error' && (
              <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="rgb(239,68,68)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
                </svg>
              </div>
            )}
          </div>
        )}

        {/* Non-blocking: informational only, never disables either button
            below. Terms of Service (app/terms/page.tsx) covers the actual
            legal responsibility; this is a reminder, not a gate, per
            explicit product direction after the 2026-07-02 version of this
            made it one. Shown once per subject - see the (user_id, subject)
            key on mic_acknowledgments. */}
        {needsAck && permission !== 'ask' && (
          <p className="text-[11px] dark:text-white/40 text-gray-500 mb-4 leading-relaxed text-center">
            Remember to get permission from anyone you record, like your lecturer. See our{' '}
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 dark:hover:text-white/60 hover:text-gray-700 transition-colors">Terms</a>.
          </p>
        )}

        {permission === 'ask' && (
          <div className="mb-4 rounded-2xl border dark:border-white/[0.08] border-black/[0.10] dark:bg-white/[0.03] bg-[#F8F6FB] px-4 py-3.5">
            <p className="text-[14px] font-semibold dark:text-white text-gray-900">Do you have permission to record this lecture?</p>
            <p className="text-[12px] dark:text-white/60 text-gray-600 leading-relaxed mt-1">
              From your lecturer or university. With it, Demist keeps the transcript, summary and notes. Without it, words are still explained live.
            </p>
            <input
              value={moduleName}
              onChange={e => setModuleName(e.target.value)}
              placeholder="Module or subject"
              maxLength={100}
              aria-label="Module or subject"
              className="mt-2.5 w-full dark:bg-white/[0.05] bg-[#FFFFFF] border dark:border-white/[0.10] border-black/[0.13] rounded-xl px-3 py-2 text-[13px] dark:text-white text-gray-900 placeholder-gray-500 focus:outline-none focus:border-brand-500/50 transition-colors"
            />
            {permissionError && <p className="text-[12px] text-red-500 mt-1.5">{permissionError}</p>}
            <button onClick={() => setShowHow(true)} className="text-[12px] text-brand-700 dark:text-brand-300 underline underline-offset-2 mt-2 hover:opacity-80 transition-opacity">
              How do I ask?
            </button>
          </div>
        )}

        {permission === 'ask' ? (
          <div className="space-y-2">
            <button
              onClick={confirmPermission}
              disabled={checkState === 'error' || savingPermission}
              className="w-full py-3 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150 disabled:opacity-40"
            >
              {savingPermission ? 'Saving…' : 'Yes, I have permission'}
            </button>
            <div className="flex gap-2">
              <button
                onClick={onCancel}
                className="flex-1 py-3 rounded-2xl dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.12] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all"
              >
                Cancel
              </button>
              <button
                onClick={justWords}
                disabled={checkState === 'error'}
                className="flex-1 py-3 rounded-2xl dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.12] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all disabled:opacity-40"
              >
                Not yet, just explain words
              </button>
            </div>
          </div>
        ) : (
        <div className="flex gap-2">
          <button
            onClick={onCancel}
            className="flex-1 py-3 rounded-2xl dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.07] border-black/[0.12] text-[14px] font-medium dark:text-gray-300 text-gray-700 active:scale-[0.97] transition-all"
          >
            Cancel
          </button>
          <button
            onClick={handleStart}
            disabled={checkState === 'error'}
            className="flex-1 py-3 rounded-2xl bg-brand-600 hover:brightness-110 text-white text-[14px] font-semibold active:scale-[0.97] transition-[filter,transform] duration-150 disabled:opacity-40"
          >
            {checkState === 'sampling' ? 'Skip check' : 'Start recording'}
          </button>
        </div>
        )}
        {showHow && <ConsentModal subject={moduleName.trim() || module} onClose={() => setShowHow(false)} onGranted={() => { if (moduleName.trim() && moduleName.trim() !== subject) onSubject(moduleName.trim()); setPermission('has') }} />}
      </div>
    </div>
  )
}
