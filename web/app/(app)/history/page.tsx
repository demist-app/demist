'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import dynamic from 'next/dynamic'
import { capture, reportWriteFailure } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { PaywallModal } from '@/components/PaywallModal'
import { summaryFailureMessage } from '@/lib/summaryFailure'
import { useRecordingSession } from '@/lib/recordingSession'
import { getDemistNative } from '@/lib/electronNative'
import { isEligibleForSummary } from '@/lib/summaryEligibility'
import { LostMoments } from '@/components/LostMoments'
import { ListenBack, ListenBackChip, useLectureAudioIds } from '@/components/ListenBack'
import { LectureNotes } from '@/components/LectureNotes'
import { useFeature } from '@/lib/useFeature'
import { SearchLectures } from '@/components/SearchLectures'
import { removeLectureAudio } from '@/lib/lectureAudio'

const SummaryViewer = dynamic(() => import('../summary-viewer').then(m => ({ default: m.SummaryViewer })), { ssr: false })
const TranscriptViewer = dynamic(() => import('../transcript-viewer').then(m => ({ default: m.TranscriptViewer })), { ssr: false })

interface SessionTerm {
  id: string
  term: string
  definition: string
  known: boolean
  context?: string | null
}

interface Session {
  id: string
  name: string | null
  subject: string | null
  synopsis: string | null
  transcript: string | null
  transcript_translation: string | null
  translation_lang: string | null
  started_at: string
  ended_at: string | null
  termCount: number
  preview: string[]
  terms?: SessionTerm[]
  expanded: boolean
  capture_mode: string | null
}

function fmtDuration(start: string, end: string | null): string {
  if (!end) return ''
  const mins = Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 60000)
  if (mins < 1) return '<1m'
  if (mins < 60) return `${mins}m`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

// termCount === 0 alone is not proof nothing was said: a full lecture whose
// every term happened to already be familiar also detects zero. Term
// detection and transcript storage are unrelated gates (support_need/consent
// decide the latter, entirely independent of vocabulary), so termCount is
// only a proxy for "probably an empty test tap", and a wrong proxy is worse
// than no proxy - it would tell someone their real lecture "had no speech
// detected". Requiring genuinely short duration alongside it is what keeps
// this from misfiring on an actual lecture that only lacked jargon.
function looksEmpty(started_at: string, ended_at: string | null, termCount: number): boolean {
  if (termCount > 0) return false
  if (!ended_at) return false
  const durationSec = (new Date(ended_at).getTime() - new Date(started_at).getTime()) / 1000
  return durationSec < 30
}

function sessionLabel(n: number, startedAt: string): string {
  const d = new Date(startedAt)
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `Session ${n} · ${date}`
}

function fmtDate(iso: string): string {
  const d = new Date(iso)
  const today = new Date(); today.setHours(0,0,0,0)
  const yesterday = new Date(today.getTime() - 86400000)
  const day = new Date(d); day.setHours(0,0,0,0)
  if (day.getTime() === today.getTime()) return 'Today'
  if (day.getTime() === yesterday.getTime()) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

export default function History() {
  const [loading, setLoading] = useState(true)
  const [sessions, setSessions] = useState<Session[]>([])
  const withAudio = useLectureAudioIds(sessions.map(s => s.id))
  const [totalCount, setTotalCount] = useState(0)
  // Lectures past the free history window. Shown as locked rows, not hidden:
  // "your Cardiac physiology lecture is locked" is a reason to pay, a list
  // that silently got shorter is not (and reads as data loss).
  const lecturePage = useFeature('lecture_page')
  const searchOn = useFeature('search') && lecturePage // results open the lecture page
  const [searching, setSearching] = useState(false)
  const [lockedSessions, setLockedSessions] = useState<{ id: string; name: string | null; subject: string | null; started_at: string; termCount: number }[]>([])
  const [loadingTerms, setLoadingTerms] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [generatingIds, setGeneratingIds] = useState<Set<string>>(new Set())
  const [failedIds, setFailedIds] = useState<Set<string>>(new Set())
  const [failReasons, setFailReasons] = useState<Record<string, string>>({})
  const [editingNameId, setEditingNameId] = useState<string | null>(null)
  const [nameInput, setNameInput] = useState('')

  // Term inline edit state
  const [editingTermId, setEditingTermId] = useState<string | null>(null)
  const [editTermName, setEditTermName] = useState('')
  const [editTermDef, setEditTermDef] = useState('')
  const [savingTermId, setSavingTermId] = useState<string | null>(null)

  // Bulk select state
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false)

  // Subject filter
  const [subjectFilter, setSubjectFilter] = useState<string | null>(null)

  const { limits, loaded: entitlementsLoaded } = useEntitlements()
  const [paywall, setPaywall] = useState<string | null>(null)

  // Dashboard keeps its own copy of the 5 most recent sessions (recentSessions,
  // in the layout-level RecordingSessionProvider) so it survives tab navigation.
  // Without also updating that copy here, deleting/renaming/summarizing a
  // session from History left Dashboard showing stale data until a full reload.
  const { setRecentSessions, profile } = useRecordingSession()

  // module_name values (lowercased) the user currently has lecturer consent
  // for, so the "no transcript" message below can tell "you could unlock this
  // one" apart from "this is a past session, nothing left to unlock". Fetched
  // once here rather than reusing ConsentManager's copy, which is local state
  // in a separate component with no shared source.
  const [consentSubjects, setConsentSubjects] = useState<Set<string>>(new Set())
  useEffect(() => {
    createClient().from('lecturer_consents').select('module_name').then(({ data }) => {
      setConsentSubjects(new Set((data ?? []).map(c => c.module_name.trim().toLowerCase())))
    })
  }, [])

  // Whether a mic-mode recording made RIGHT NOW, with the subject given,
  // would save its transcript under the CURRENT profile and consents. Mirrors
  // the eligibility check in recordingSession.tsx, which only ever looks at
  // profile/consent state at the moment a session ends - so a session
  // recorded before support_need or a consent existed stays un-transcripted
  // forever, on purpose (the copyright basis for saving it never existed for
  // that recording). This function exists purely to tell that case apart from
  // "you could fix this today", which is what was missing: the message below
  // used to say "set a support need to unlock" unconditionally, even to a
  // user who already had one set, because it never checked current state at
  // all - just whether transcript was null.
  const currentlyEligible = (subject: string | null) => {
    const supportNeed = profile?.support_need
    if (supportNeed && supportNeed !== 'none') return true
    return consentSubjects.has((subject ?? '').trim().toLowerCase())
  }

  const summarizingRef = useRef(new Set<string>())

  // Waits for entitlements. This effect used to run once on mount, while
  // `limits` still held the free default from useEntitlements' first render,
  // so EVERY user got the 7-day filter: paid, comped and trial Pro users saw
  // exactly what free users saw, beside a banner telling them the rest was
  // "waiting in Pro". Comped Pro never actually delivered its main feature.
  useEffect(() => {
    if (!entitlementsLoaded) return
    const supabase = createClient()
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      const user = session?.user
      if (!user) return
      capture('history_viewed')

      let sessionsQuery = supabase
        .from('sessions')
        .select('id, name, subject, synopsis, transcript, transcript_translation, translation_lang, started_at, ended_at, capture_mode')
        .eq('user_id', user.id)
        .order('started_at', { ascending: false })
        .limit(100)
      if (limits.historyDays != null) {
        sessionsQuery = sessionsQuery.gte('started_at', new Date(Date.now() - limits.historyDays * 86400000).toISOString())
      }

      const cutoff = limits.historyDays != null ? new Date(Date.now() - limits.historyDays * 86400000).toISOString() : null
      const [{ data: sessionsRaw }, { count }, { data: lockedRaw }] = await Promise.all([
        sessionsQuery,
        supabase
          .from('sessions')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id),
        cutoff
          ? supabase.from('sessions').select('id, name, subject, started_at').eq('user_id', user.id)
              .lt('started_at', cutoff).order('started_at', { ascending: false }).limit(100)
          : Promise.resolve({ data: [] as { id: string; name: string | null; subject: string | null; started_at: string }[] }),
      ])

      // Before the early return below, not after it: someone whose lectures
      // are ALL older than the window (everyone, the day their Pro ends) used
      // to get "No sessions yet" and no sign that anything was locked.
      setTotalCount(count ?? sessionsRaw?.length ?? 0)
      if (lockedRaw?.length) {
        const { data: lockedTermRows } = await supabase.from('terms').select('session_id').in('session_id', lockedRaw.map(l => l.id))
        const lockedCounts: Record<string, number> = {}
        for (const r of lockedTermRows ?? []) lockedCounts[r.session_id] = (lockedCounts[r.session_id] ?? 0) + 1
        setLockedSessions(lockedRaw.map(l => ({ ...l, termCount: lockedCounts[l.id] ?? 0 })))
      } else {
        setLockedSessions([])
      }

      if (!sessionsRaw?.length) { setLoading(false); return }

      const ids = sessionsRaw.map(s => s.id)
      const { data: termRows } = await supabase
        .from('terms')
        .select('session_id, term')
        .in('session_id', ids)
        .order('created_at', { ascending: true })

      const countMap: Record<string, number> = {}
      const previewMap: Record<string, string[]> = {}
      for (const r of termRows ?? []) {
        countMap[r.session_id] = (countMap[r.session_id] ?? 0) + 1
        if ((previewMap[r.session_id] ??= []).length < 3) previewMap[r.session_id].push(r.term)
      }

      const built = sessionsRaw.map(s => ({
        ...s,
        name: (s as { name?: string | null }).name ?? null,
        synopsis: s.synopsis ?? null,
        transcript: (s as { transcript?: string | null }).transcript ?? null,
        transcript_translation: (s as { transcript_translation?: string | null }).transcript_translation ?? null,
        translation_lang: (s as { translation_lang?: string | null }).translation_lang ?? null,
        capture_mode: (s as { capture_mode?: string | null }).capture_mode ?? null,
        termCount: countMap[s.id] ?? 0,
        preview: previewMap[s.id] ?? [],
        expanded: false,
        terms: undefined as SessionTerm[] | undefined,
      }))

      const targetId = new URLSearchParams(window.location.search).get('session')
      if (targetId && built.find(s => s.id === targetId)) {
        const { data: termsData } = await supabase
          .from('terms')
          .select('id, term, definition, known, context')
          .eq('session_id', targetId)
          .order('created_at', { ascending: true })
        const idx = built.findIndex(s => s.id === targetId)
        if (idx !== -1) {
          built[idx] = { ...built[idx], terms: (termsData ?? []) as SessionTerm[], expanded: true }
        }
        setTimeout(() => {
          document.getElementById(`session-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 150)
      }

      setSessions(built)
      setLoading(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entitlementsLoaded, limits.historyDays])

  const exitSelectMode = () => {
    setSelectMode(false)
    setSelectedIds(new Set())
    setConfirmBulkDelete(false)
  }

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
    setConfirmBulkDelete(false)
  }

  const selectAll = () => {
    const visible = subjectFilter ? sessions.filter(s => s.subject === subjectFilter) : sessions
    setSelectedIds(new Set(visible.map(s => s.id)))
    setConfirmBulkDelete(false)
  }

  const deselectAll = () => {
    setSelectedIds(new Set())
    setConfirmBulkDelete(false)
  }

  const bulkDelete = async () => {
    if (selectedIds.size === 0) return
    setBulkDeleting(true)
    try {
      const supabase = createClient()
      const ids = [...selectedIds]
      await supabase.from('terms').delete().in('session_id', ids)
      await supabase.from('sessions').delete().in('id', ids)
      await removeLectureAudio(ids)
      setSessions(prev => prev.filter(s => !selectedIds.has(s.id)))
      setRecentSessions(prev => prev.filter(s => !selectedIds.has(s.id)))
      setTotalCount(prev => prev - ids.length)
      exitSelectMode()
    } catch (e) {
      console.error('bulkDelete error:', e)
      alert('Failed to delete sessions. Please try again.')
    } finally {
      setBulkDeleting(false)
    }
  }

  const maybeSummarize = async (s: Session) => {
    if (s.synopsis || s.termCount === 0) return
    if (summarizingRef.current.has(s.id)) return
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
    summarizingRef.current.add(s.id)
    setGeneratingIds(prev => new Set(prev).add(s.id))
    setFailedIds(prev => { const next = new Set(prev); next.delete(s.id); return next })
    let succeeded = false
    let skipFailed = false
    let reason: string | undefined
    try {
      const supabase = createClient()
      const { data: termRows } = await supabase
        .from('terms')
        .select('term, definition')
        .eq('session_id', s.id)
        .limit(60)
      if (!termRows?.length) { skipFailed = true; return }

      const native = getDemistNative()
      if (native) {
        // On-device: no edge function in the loop, so this replicates the
        // same mic-mode eligibility gate summarize-session enforces
        // server-side (see lib/summaryEligibility.ts) before running the
        // local model.
        if (!s.capture_mode || s.capture_mode === 'microphone') {
          const eligible = await isEligibleForSummary(s.subject, profile?.support_need)
          if (!eligible) { reason = 'not_eligible'; return }
        }
        const synopsis = await native.summarize(termRows, s.subject)
        if (synopsis) {
          const { error: synErr } = await supabase.from('sessions').update({ synopsis }).eq('id', s.id)
      reportWriteFailure('session.synopsis_history', synErr)
          setSessions(prev => prev.map(x => x.id === s.id ? { ...x, synopsis } : x))
          setRecentSessions(prev => prev.map(x => x.id === s.id ? { ...x, synopsis } : x))
          succeeded = true
        }
        return
      }

      const { data, error } = await supabase.functions.invoke('summarize-session', {
        body: { session_id: s.id, subject: s.subject, terms: termRows },
      })
      reason = data?.reason
      if (!error && data?.ok && data?.synopsis) {
        setSessions(prev => prev.map(x => x.id === s.id ? { ...x, synopsis: data.synopsis } : x))
        setRecentSessions(prev => prev.map(x => x.id === s.id ? { ...x, synopsis: data.synopsis } : x))
        succeeded = true
      }
    } catch (e) {
      console.error('summarize-session error:', e)
    } finally {
      summarizingRef.current.delete(s.id)
      setGeneratingIds(prev => { const next = new Set(prev); next.delete(s.id); return next })
      if (!succeeded && !skipFailed) {
        setFailedIds(prev => new Set(prev).add(s.id))
        setFailReasons(prev => ({ ...prev, [s.id]: reason ?? '' }))
      }
    }
  }

  const retrySummarize = (s: Session) => {
    summarizingRef.current.delete(s.id)
    setFailedIds(prev => { const next = new Set(prev); next.delete(s.id); return next })
    maybeSummarize(s)
  }

  const toggleExpand = async (id: string) => {
    if (selectMode) { toggleSelect(id); return }
    if (loadingTerms === id) return // already opening; a second click is impatience, not a request
    const target = sessions.find(x => x.id === id)
    if (target && !target.expanded) {
      maybeSummarize(target)
      capture('history_session_expanded', { term_count: target.termCount })
    }

    setSessions(prev => {
      const s = prev.find(x => x.id === id)
      if (!s) return prev
      if (s.terms !== undefined) return prev.map(x => x.id === id ? { ...x, expanded: !x.expanded } : x)
      return prev
    })

    const s = sessions.find(x => x.id === id)
    if (!s || s.terms !== undefined) return

    setLoadingTerms(id)
    const supabase = createClient()
    const { data } = await supabase
      .from('terms')
      .select('id, term, definition, known, context')
      .eq('session_id', id)
      .order('created_at', { ascending: true })

    setSessions(prev =>
      prev.map(x => x.id === id ? { ...x, terms: (data ?? []) as SessionTerm[], expanded: true } : x)
    )
    setLoadingTerms(null)
  }

  const toggleKnown = async (termId: string, currentlyKnown: boolean) => {
    setSessions(prev =>
      prev.map(s => ({
        ...s,
        terms: s.terms?.map(t => t.id === termId ? { ...t, known: !currentlyKnown } : t),
      }))
    )
    const { error } = await createClient().from('terms').update({ known: !currentlyKnown }).eq('id', termId)
    if (error) {
      setSessions(prev =>
        prev.map(s => ({
          ...s,
          terms: s.terms?.map(t => t.id === termId ? { ...t, known: currentlyKnown } : t),
        }))
      )
    }
  }

  const startEditTerm = (t: SessionTerm) => {
    setEditingTermId(t.id)
    setEditTermName(t.term)
    setEditTermDef(t.definition)
  }

  const cancelEditTerm = () => setEditingTermId(null)

  const saveEditTerm = async (termId: string) => {
    const newTerm = editTermName.trim()
    const newDef = editTermDef.trim()
    if (!newTerm || !newDef) { cancelEditTerm(); return }
    setSavingTermId(termId)
    try {
      const { error: editErr } = await createClient().from('terms').update({ term: newTerm, definition: newDef }).eq('id', termId)
    reportWriteFailure('term.edit', editErr)
      setSessions(prev =>
        prev.map(s => ({
          ...s,
          terms: s.terms?.map(t => t.id === termId ? { ...t, term: newTerm, definition: newDef } : t),
        }))
      )
      setEditingTermId(null)
    } catch (e) {
      console.error('saveEditTerm error:', e)
    } finally {
      setSavingTermId(null)
    }
  }

  const deleteSession = async (id: string) => {
    setDeletingId(id)
    setConfirmingId(null)
    try {
      const supabase = createClient()
      await supabase.from('terms').delete().eq('session_id', id)
      await supabase.from('sessions').delete().eq('id', id)
      await removeLectureAudio([id])
      setSessions(prev => prev.filter(s => s.id !== id))
      setRecentSessions(prev => prev.filter(s => s.id !== id))
      setTotalCount(prev => prev - 1)
    } catch (e) {
      console.error('deleteSession error:', e)
      alert('Failed to delete session. Please try again.')
    } finally {
      setDeletingId(null)
    }
  }

  const startRename = (s: Session) => {
    setEditingNameId(s.id)
    setNameInput(s.name ?? '')
    setConfirmingId(null)
  }

  const saveSessionName = async (id: string) => {
    const name = nameInput.trim().slice(0, 80) || null
    const prev_name = sessions.find(s => s.id === id)?.name ?? null
    setEditingNameId(null)
    setSessions(prev => prev.map(s => s.id === id ? { ...s, name } : s))
    setRecentSessions(prev => prev.map(s => s.id === id ? { ...s, name } : s))
    const { error } = await createClient().from('sessions').update({ name }).eq('id', id)
    if (error) {
      setSessions(prev => prev.map(s => s.id === id ? { ...s, name: prev_name } : s))
      setRecentSessions(prev => prev.map(s => s.id === id ? { ...s, name: prev_name } : s))
    }
  }

  const sessionNumber = (i: number) => totalCount - i

  const subjectOptions = [...new Set(sessions.map(s => s.subject).filter(Boolean))] as string[]
  const visibleSessions = subjectFilter ? sessions.filter(s => s.subject === subjectFilter) : sessions
  // The module whose master notes to offer: the one picked, or the only one there is.
  const notesModule = subjectFilter ?? (subjectOptions.length === 1 ? subjectOptions[0] : null)

  const grouped: { label: string; sessions: { s: Session; n: number }[] }[] = []
  visibleSessions.forEach((s) => {
    const i = sessions.indexOf(s)
    const label = fmtDate(s.started_at)
    const last = grouped[grouped.length - 1]
    if (last && last.label === label) last.sessions.push({ s, n: sessionNumber(i) })
    else grouped.push({ label, sessions: [{ s, n: sessionNumber(i) }] })
  })

  const allSelected = visibleSessions.length > 0 && visibleSessions.every(s => selectedIds.has(s.id))

  return (
    <main className="min-h-dvh dark:bg-[#110B1C] bg-[#F3F0F8] dark:text-white text-gray-900 flex flex-col nav-bottom-pad">
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full bg-brand-700/[0.05] blur-[120px]" />
      </div>

      <header className="relative z-10 shrink-0 flex items-center justify-between pl-4 pr-[108px] sm:px-6 h-14 border-b dark:border-white/[0.05] border-black/[0.06]">
        <span className="font-semibold tracking-tight text-[15px]">
          {selectMode
            ? selectedIds.size > 0
              ? `${selectedIds.size} selected`
              : 'Select sessions'
            : 'Session History'}
        </span>
        <div className="flex items-center gap-2">
          {selectMode ? (
            <>
              <button
                onClick={allSelected ? deselectAll : selectAll}
                className="text-[13px] text-brand-600 dark:text-brand-400 hover:opacity-80 transition-opacity px-2 py-1"
              >
                {allSelected ? 'Deselect all' : 'Select all'}
              </button>
              <button
                onClick={exitSelectMode}
                className="text-[13px] text-gray-600 hover:text-gray-500 transition-colors px-2 py-1"
              >
                Cancel
              </button>
            </>
          ) : (
            !loading && !searching && sessions.length > 0 && (
              <button
                onClick={() => setSelectMode(true)}
                className="text-[13px] text-gray-600 hover:dark:text-white/70 hover:text-gray-900 transition-colors px-2 py-1"
              >
                Select
              </button>
            )
          )}
        </div>
      </header>

      {searchOn && !loading && !selectMode && (sessions.length > 0 || lockedSessions.length > 0) && (
        <SearchLectures known={sessions} historyDays={limits.historyDays} onActive={setSearching} />
      )}

      {!loading && !searching && subjectOptions.length > 1 && (
        <div className="shrink-0 px-4 sm:px-6 py-2 border-b dark:border-white/[0.05] border-black/[0.06]">
          <div className="flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
            {subjectOptions.map(s => (
              <button
                key={s}
                onClick={() => setSubjectFilter(subjectFilter === s ? null : s)}
                className={`shrink-0 text-[12px] font-medium px-3 py-1.5 rounded-full border transition-colors ${subjectFilter === s ? 'bg-brand-500 text-white border-brand-500' : 'dark:border-white/10 border-black/10 text-gray-600 dark:hover:border-white/20 hover:border-black/20'}`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {!loading && !selectMode && !searching && notesModule && (
        <div className="shrink-0 w-full max-w-3xl mx-auto px-4 sm:px-6 py-2">
          <Link
            href={`/notes?module=${encodeURIComponent(notesModule)}`}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity"
          >
            Master notes for {notesModule} →
          </Link>
        </div>
      )}

      <div className="flex-1 overflow-y-auto" hidden={searching}>
        <div className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-4 animate-step opacity-0" style={{ animationFillMode: 'forwards' }}>
          {loading && (
            <div className="animate-pulse space-y-6">
              {[0,1].map(g => (
                <div key={g}>
                  <div className="h-2 w-16 dark:bg-white/[0.05] bg-[#F8F6FB] rounded-full mb-3" />
                  <div className="space-y-2">
                    {[0,1,2].map(i => (
                      <div key={i} className="flex items-center gap-3 dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.06] border-black/[0.16] rounded-2xl px-4 py-3">
                        <div className="flex-1 flex flex-col gap-2">
                          <div className="h-3.5 w-40 dark:bg-white/[0.07] bg-[#ECE8F4] rounded-full" />
                          <div className="h-3 w-24 dark:bg-white/[0.05] bg-[#F8F6FB] rounded-full" />
                        </div>
                        <div className="flex flex-col items-end gap-1.5 mr-8">
                          <div className="h-4 w-6 dark:bg-white/[0.07] bg-[#ECE8F4] rounded" />
                          <div className="h-2.5 w-8 dark:bg-white/[0.05] bg-[#F8F6FB] rounded-full" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && sessions.length === 0 && lockedSessions.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center gap-2">
              <p className="text-gray-600 text-[14px] font-medium">No sessions yet</p>
              <p className="dark:text-white/60 text-gray-700 text-[13px]">Record or import a lecture to get started.</p>
              <div className="flex items-center gap-2 mt-2">
                <a href="/dashboard" className="px-4 py-2 rounded-xl bg-brand-600 hover:brightness-110 text-white text-[13px] font-semibold transition-all active:scale-[0.97]">Start recording</a>
                <a href="/import" className="px-4 py-2 rounded-xl dark:bg-white/[0.05] bg-[#F8F6FB] border dark:border-white/[0.08] border-black/[0.13] text-[13px] font-medium dark:text-gray-300 text-gray-700 hover:dark:bg-white/[0.08] transition-all active:scale-[0.97]">Import a file</a>
              </div>
            </div>
          )}

          {grouped.map(group => (
            <div key={group.label} className="mb-6">
              <p className="text-[10px] font-bold tracking-[0.18em] text-gray-600 uppercase mb-3">
                {group.label}
              </p>
              <div className="space-y-2">
                {group.sessions.map(({ s, n }) => {
                  const isSelected = selectedIds.has(s.id)
                  return (
                    <div
                      key={s.id}
                      id={`session-${s.id}`}
                      className={`dark:bg-white/[0.03] bg-[#FFFFFF] border rounded-2xl overflow-hidden transition-colors duration-150 ${
                        isSelected
                          ? 'dark:border-brand-500/40 border-brand-500/50 dark:bg-brand-500/[0.05] bg-brand-50'
                          : 'dark:border-white/[0.07] border-black/[0.16] hover:bg-brand-500/[0.04] hover:border-brand-500/[0.15]'
                      }`}
                    >
                      <div className="flex items-center px-4 py-3.5 gap-3">
                        {selectMode && (
                          <button
                            onClick={() => toggleSelect(s.id)}
                            className="shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors"
                            style={{
                              borderColor: isSelected ? '#5B3F8F' : 'rgba(107,114,128,0.5)',
                              background: isSelected ? '#5B3F8F' : 'transparent',
                            }}
                          >
                            {isSelected && (
                              <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                                <path d="M2 5l2.5 2.5L8 3" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            )}
                          </button>
                        )}

                        <div
                          className="flex-1 min-w-0"
                          onClick={() => selectMode ? toggleSelect(s.id) : undefined}
                        >
                          {editingNameId === s.id ? (
                            <input
                              autoFocus
                              value={nameInput}
                              onChange={e => setNameInput(e.target.value)}
                              onBlur={() => saveSessionName(s.id)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') saveSessionName(s.id)
                                if (e.key === 'Escape') setEditingNameId(null)
                              }}
                              placeholder={sessionLabel(n, s.started_at)}
                              maxLength={80}
                              className="text-[14px] font-medium bg-transparent border-b border-brand-500/50 focus:outline-none dark:text-white/90 text-gray-900 w-full pb-0.5"
                            />
                          ) : (
                            <div
                              className={`flex items-center gap-1.5 ${selectMode ? 'cursor-pointer' : ''}`}
                              onClick={() => { if (!selectMode) { setConfirmingId(null); toggleExpand(s.id) } }}
                            >
                              {s.name ? (
                                <p className="text-[14px] font-medium truncate cursor-pointer dark:text-white/90 text-gray-900">
                                  {s.name}
                                </p>
                              ) : (
                                <button
                                  onClick={e => { e.stopPropagation(); startRename(s) }}
                                  className="text-[14px] font-medium text-gray-500 hover:dark:text-white/70 hover:text-gray-700 transition-colors truncate text-left"
                                  title="Click to name this session"
                                >
                                  {sessionLabel(n, s.started_at)}
                                  <span className="ml-1.5 text-[11px] dark:text-white/60 text-gray-700 font-normal">+ name</span>
                                </button>
                              )}
                            </div>
                          )}
                          <div className="flex items-center gap-2 mt-0.5">
                            <p className="text-[12px] text-gray-600">
                              {fmtTime(s.started_at)}
                              {fmtDuration(s.started_at, s.ended_at) && ` · ${fmtDuration(s.started_at, s.ended_at)}`}
                            </p>
                            {s.subject && (
                              <span className="text-[10px] font-medium dark:text-brand-400/80 text-brand-700 dark:bg-brand-500/10 bg-brand-500/[0.08] border dark:border-brand-500/20 border-brand-600/20 rounded-full px-2 py-px truncate max-w-[120px]">
                                {s.subject}
                              </span>
                            )}
                            {withAudio.has(s.id) && <ListenBackChip />}
                          </div>
                          {!s.expanded && s.preview.length > 0 && (
                            <div className="flex items-center gap-1.5 mt-2 overflow-hidden">
                              {s.preview.map((t, ti) => (
                                <span key={ti} className="text-[11px] dark:text-white/60 text-gray-600 dark:bg-white/[0.04] bg-[#F1EEF7] border dark:border-white/[0.06] border-black/[0.08] rounded-full px-2 py-0.5 truncate shrink-0 max-w-[140px]">
                                  {t.length > 20 ? `${t.slice(0, 20)}…` : t}
                                </span>
                              ))}
                              {s.termCount > 3 && (
                                <span className="text-[11px] text-gray-600 shrink-0">+{s.termCount - 3}</span>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right mr-1">
                            <p className="text-[14px] font-semibold dark:text-brand-400 text-brand-700">{s.termCount}</p>
                            <p className="text-[11px] text-gray-600">words</p>
                          </div>

                          {!selectMode && (
                            <>
                              {confirmingId === s.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => setConfirmingId(null)}
                                    className="text-[12px] dark:text-white/60 text-gray-700 hover:text-gray-500 transition-colors px-2 py-1"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    onClick={() => deleteSession(s.id)}
                                    disabled={deletingId === s.id}
                                    className="text-[12px] font-medium text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 transition-colors px-2 py-1 disabled:opacity-40"
                                  >
                                    {deletingId === s.id ? '…' : 'Delete'}
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-0.5">
                                  <button
                                    onClick={() => startRename(s)}
                                    title="Rename session"
                                    className="text-gray-700 hover:dark:text-brand-400 hover:text-brand-700 transition-colors p-1"
                                  >
                                    <PencilIcon />
                                  </button>
                                  <button
                                    onClick={() => setConfirmingId(s.id)}
                                    title="Delete session"
                                    className="dark:text-white/60 text-gray-700 hover:text-red-700 dark:hover:text-red-400 transition-colors p-1"
                                  >
                                    <TrashIcon />
                                  </button>
                                </div>
                              )}

                              {/* A 40px target with a spinner while the words load
                                  (2026-11-29): the bare 16px arrow was rage-clicked
                                  by 5 people in 30 days. */}
                              <button
                                onClick={() => { setConfirmingId(null); toggleExpand(s.id) }}
                                aria-label={s.expanded ? 'Collapse session' : 'Expand session'}
                                aria-busy={loadingTerms === s.id}
                                className="p-3 -m-2 rounded-xl hover:dark:bg-white/[0.06] hover:bg-black/[0.05] transition-colors"
                              >
                                {loadingTerms === s.id
                                  ? <span className="block w-4 h-4 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" aria-hidden />
                                  : <ChevronIcon expanded={s.expanded} />}
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {s.expanded && !selectMode && (
                        <div className="px-4 pb-4 border-t dark:border-white/[0.04] border-black/[0.05]">
                          {s.synopsis ? (
                            <div className="pt-3 pb-1">
                              <SummaryViewer synopsis={s.synopsis} sessionId={s.id} subject={s.subject} year={null} />
                            </div>
                          ) : generatingIds.has(s.id) ? (
                            <p className="text-[12px] dark:text-white/60 text-gray-700 pt-3 pb-1">Generating summary…</p>
                          ) : failedIds.has(s.id) ? (
                            <div className="flex items-center gap-3 pt-3 pb-1">
                              <p className="text-[12px] dark:text-white/60 text-gray-700">{summaryFailureMessage(failReasons[s.id])}</p>
                              <button onClick={() => retrySummarize(s)} className="text-[12px] text-brand-500 hover:dark:text-brand-400 hover:text-brand-700 transition-colors shrink-0">Retry</button>
                            </div>
                          ) : null}

                          {lecturePage && <Link href={`/history/${s.id}`} className="inline-block mt-3 text-[13px] font-semibold text-brand-700 dark:text-brand-300 hover:opacity-80">Open this lecture →</Link>}
                          <LectureNotes sessionId={s.id} title={s.name || s.subject || 'Lecture notes'} transcript={s.transcript ?? null} />
                          <ListenBack sessionId={s.id} transcript={s.transcript ?? null} />

                          <LostMoments sessionId={s.id} startedAt={s.started_at} transcript={s.transcript ?? null} />

                          {s.transcript ? (
                            <details className="mt-3 group">
                              <summary className="cursor-pointer list-none flex items-center gap-1.5 text-[12px] font-medium dark:text-white/50 text-gray-600 hover:dark:text-white/80 hover:text-gray-900 transition-colors">
                                <svg className="transition-transform group-open:rotate-90" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
                                Transcript
                              </summary>
                              <div className="mt-2">
                                <TranscriptViewer transcript={s.transcript} subject={s.subject} year={null} sessionId={s.id} terms={s.terms?.map(t => ({ term: t.term, definition: t.definition, context: t.context }))} translation={s.transcript_translation} translationLang={s.translation_lang} />
                              </div>
                            </details>
                          ) : s.capture_mode === 'microphone' && looksEmpty(s.started_at, s.ended_at, s.termCount) ? (
                            // Short AND zero terms - a genuine lecture that
                            // simply had no unfamiliar vocabulary would still
                            // fail termCount, but not also run under 30s. The
                            // old copy told every empty test tap to "set a
                            // support need", which was simply wrong for this
                            // case: there was nothing to unlock in the first
                            // place, term detection and transcript storage
                            // being unrelated gates.
                            <p className="text-[12px] text-gray-500 dark:text-white/60 mt-2 leading-relaxed">
                              No transcript because this recording was very short and nothing was said.
                            </p>
                          ) : s.capture_mode === 'microphone' && currentlyEligible(s.subject) ? (
                            // The precondition IS met right now - this session
                            // simply predates it. Telling this user to "set a
                            // support need" when they already have one is the
                            // exact confusion that prompted this fix: it read as
                            // the feature not working, when the setting they were
                            // told to make had already been made.
                            <p className="text-[12px] text-gray-500 dark:text-white/60 mt-2 leading-relaxed">
                              No transcript. This recording was made before your support need or lecturer consent was in place, so it can&apos;t be unlocked after the fact. Recordings from now on will save in full.
                            </p>
                          ) : s.capture_mode === 'microphone' ? (
                            <p className="text-[12px] text-gray-500 dark:text-white/60 mt-2 leading-relaxed">
                              Live sessions keep your glossary, not the lecture transcript.{' '}
                              <Link href="/profile" className="text-brand-600 dark:text-brand-400 underline underline-offset-2">Set a support need in your profile, or ask your lecturer, to unlock full notes.</Link>
                            </p>
                          ) : null}

                          {loadingTerms === s.id && <p className="dark:text-white/60 text-gray-700 text-[13px] py-3">Loading…</p>}
                          {s.terms && s.terms.length === 0 && (
                            <div className="py-3">
                              <p className="dark:text-white/60 text-gray-700 text-[13px]">No terms were detected. Check your microphone is picking up audio clearly.</p>
                              <a href="/dashboard" className="inline-block mt-1.5 text-[13px] dark:text-brand-400 text-brand-700 hover:opacity-80 transition-opacity">
                                Try another recording →
                              </a>
                            </div>
                          )}
                          {s.terms && s.terms.length > 0 && (
                            <div className="pt-3">
                              <p className="text-[10px] font-bold tracking-[0.15em] text-gray-600 uppercase mb-2">Words</p>
                              <div className="space-y-2">
                                {s.terms.map(t => (
                                  <div key={t.id} className="group flex items-start gap-2">
                                    {editingTermId === t.id ? (
                                      <div className="flex-1 min-w-0 space-y-1.5">
                                        <input
                                          autoFocus
                                          value={editTermName}
                                          onChange={e => setEditTermName(e.target.value)}
                                          onKeyDown={e => { if (e.key === 'Escape') cancelEditTerm() }}
                                          placeholder="Term name"
                                          className="w-full text-[13px] font-semibold dark:text-white text-gray-900 dark:bg-white/[0.05] bg-[#ECE8F4] border dark:border-brand-500/30 border-brand-500/40 rounded-lg px-2.5 py-1.5 focus:outline-none"
                                        />
                                        <textarea
                                          value={editTermDef}
                                          onChange={e => setEditTermDef(e.target.value)}
                                          onKeyDown={e => {
                                            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEditTerm(t.id) }
                                            if (e.key === 'Escape') cancelEditTerm()
                                          }}
                                          rows={2}
                                          placeholder="Definition"
                                          className="w-full text-[12px] dark:text-white/80 text-gray-700 dark:bg-white/[0.05] bg-[#ECE8F4] border dark:border-brand-500/30 border-brand-500/40 rounded-lg px-2.5 py-1.5 resize-none focus:outline-none leading-relaxed"
                                        />
                                        <div className="flex items-center gap-2">
                                          <button
                                            onClick={() => saveEditTerm(t.id)}
                                            disabled={savingTermId === t.id}
                                            className="text-[11px] font-semibold text-brand-700 dark:text-brand-400 hover:text-brand-800 dark:hover:text-brand-300 disabled:opacity-40 transition-colors"
                                          >
                                            {savingTermId === t.id ? 'Saving…' : 'Save'}
                                          </button>
                                          <button onClick={cancelEditTerm} className="text-[11px] text-gray-600 hover:text-gray-500 transition-colors">Cancel</button>
                                        </div>
                                      </div>
                                    ) : (
                                      <>
                                        <div className="flex-1 min-w-0">
                                          <span className={`text-[calc(0.8125rem*var(--df-scale))] font-medium ${t.known ? 'text-gray-600 line-through' : 'dark:text-white/80 text-gray-800'}`}>
                                            {t.term}
                                          </span>
                                          <span className="text-gray-600 text-[calc(0.8125rem*var(--df-scale))]">: {t.definition}</span>
                                        </div>
                                        <button
                                          onClick={() => startEditTerm(t)}
                                          title="Edit term"
                                          className="shrink-0 mt-0.5 p-0.5 text-gray-700 hover:dark:text-brand-400 hover:text-brand-700 transition-colors opacity-0 group-hover:opacity-100"
                                        >
                                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                          </svg>
                                        </button>
                                        <button
                                          onClick={() => toggleKnown(t.id, t.known)}
                                          title={t.known ? 'Mark as not known' : 'Mark as known'}
                                          className={`shrink-0 mt-0.5 text-[17px] leading-none transition-colors ${
                                            t.known ? 'text-emerald-500 hover:text-gray-600' : 'text-gray-700 hover:text-emerald-500'
                                          }`}
                                        >
                                          ✓
                                        </button>
                                      </>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          {/* The wall people actually meet. This was a 12px grey link at the
              bottom of the list, which reads as a footnote rather than a
              locked door - and it now has to do real work, since shortening
              the window to 7 days puts 36 of 55 active users behind it. Says
              how much is locked, because "14 more sessions" is a concrete
              loss and "older than 7 days" is an abstraction. */}
          {limits.historyDays != null && totalCount > sessions.length && (
            <button
              onClick={() => setPaywall('history_depth')}
              className="w-full mt-2 rounded-2xl px-5 py-4 text-left border dark:border-brand-500/25 border-brand-600/25 dark:bg-brand-500/[0.06] bg-brand-500/[0.08] hover:brightness-105 active:scale-[0.99] transition-all"
            >
              <p className="text-[14px] font-semibold dark:text-brand-300 text-brand-800">
                {totalCount - sessions.length} older {totalCount - sessions.length === 1 ? 'lecture is' : 'lectures are'} waiting in Pro
              </p>
              <p className="text-[12.5px] mt-1 leading-relaxed dark:text-white/55 text-gray-600">
                Free keeps the last {limits.historyDays} days. Nothing has been deleted: Pro unlocks
                all of it, so your whole term is still here at revision time.
              </p>
            </button>
          )}
          {limits.historyDays != null && lockedSessions.length > 0 && (
            <div className="mt-3 space-y-2">
              {lockedSessions.map(l => (
                <button
                  key={l.id}
                  onClick={() => { capture('history_locked_row_clicked', { terms: l.termCount }); setPaywall('history_locked') }}
                  className="w-full flex items-center gap-3 rounded-2xl px-4 py-3 text-left border dark:border-white/[0.06] border-black/[0.08] dark:bg-white/[0.02] bg-[#FFFFFF] opacity-70 hover:opacity-100 transition-opacity"
                  aria-label="Locked lecture. Upgrade to Pro to open it."
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 dark:text-brand-400/70 text-brand-700/70" aria-hidden="true">
                    <rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[14px] font-medium truncate dark:text-white/80 text-gray-800">
                      {l.name || l.subject || 'Lecture'}
                    </span>
                    <span className="block text-[12px] text-gray-500 mt-0.5">
                      {new Date(l.started_at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
                      {l.termCount > 0 && ` · ${l.termCount} ${l.termCount === 1 ? 'term' : 'terms'}`}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {paywall && <PaywallModal source={paywall} onClose={() => setPaywall(null)} />}

      {/* Bulk action bar */}
      {selectMode && selectedIds.size > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-50 flex items-center justify-between px-4 sm:px-6 py-4 dark:bg-[#1a1328]/95 bg-white/95 border-t dark:border-white/[0.07] border-black/[0.10]" style={{ backdropFilter: 'blur(16px)' }}>
          <p className="text-[14px] font-medium dark:text-white/80 text-gray-700">
            {selectedIds.size} session{selectedIds.size !== 1 ? 's' : ''} selected
          </p>
          <div className="flex items-center gap-2">
            {confirmBulkDelete ? (
              <>
                <button
                  onClick={() => setConfirmBulkDelete(false)}
                  className="text-[13px] text-gray-600 hover:text-gray-500 px-3 py-1.5"
                >
                  Cancel
                </button>
                <button
                  onClick={bulkDelete}
                  disabled={bulkDeleting}
                  className="text-[13px] font-semibold text-white bg-red-500 hover:bg-red-600 disabled:opacity-50 px-4 py-1.5 rounded-xl transition-colors"
                >
                  {bulkDeleting ? 'Deleting…' : `Delete ${selectedIds.size}`}
                </button>
              </>
            ) : (
              <button
                onClick={() => setConfirmBulkDelete(true)}
                className="text-[13px] font-semibold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 border border-red-500/30 hover:border-red-500/50 px-4 py-1.5 rounded-xl transition-colors"
              >
                Delete selected
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  )
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      className={`text-gray-600 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  )
}
