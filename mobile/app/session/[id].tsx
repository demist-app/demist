// One lecture in five parts, as web/app/(app)/history/[id]: Notes, Ask, Quiz,
// Words and Transcript. Notes holds the summary, the moments marked "I'm lost" (with the words
// around them). The transcript is there only where consent allowed it.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Alert, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { supabase } from '../../lib/supabase'
import { usePrefs } from '../../lib/prefs'
import { capture, reportWriteFailure } from '../../lib/analytics'
import { useAccount } from '../../lib/account'
import { markOpened } from '../../lib/studyPlan'
import { seePro } from '../../lib/studyTools'
import { notesState, subscribeNotes } from '../../lib/notes'
import { lectureTitle, minutes, clockFromMs, excerpt, paragraphs } from '../../lib/format'
import { radius } from '../../lib/theme'
import { Button, Card, Chip, Loading, ReadAloud, Screen, SectionLabel, T, Input, ListGroup, ListRow, haptic } from '../../components/ui'
import { BackIcon, CloseIcon } from '../../components/icons'
import { LectureNotes } from '../../components/LectureNotes'
import { Ask } from '../../components/lecture/Ask'
import { Quiz } from '../../components/lecture/Quiz'

type Tab = 'notes' | 'ask' | 'quiz' | 'words' | 'transcript'
const TABS: { key: Tab; label: string }[] = [
  { key: 'notes', label: 'Notes' }, { key: 'ask', label: 'Ask' }, { key: 'quiz', label: 'Quiz' }, { key: 'words', label: 'Words' }, { key: 'transcript', label: 'Transcript' },
]

interface Lecture {
  id: string; name: string | null; subject: string | null; started_at: string; ended_at: string | null
  synopsis: string | null; transcript: string | null; capture_mode: string | null; summary: string | null
}
interface Term { id: string; term: string; definition: string; created_at: string }
interface Mark { at_ms: number; transcript_offset: number }

const TERM_WINDOW_BEFORE_MS = 3 * 60_000
const TERM_WINDOW_AFTER_MS = 2 * 60_000

const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The words Demist explained, picked out where they occur in the transcript
// (asked for by the owner, 2026-10-30; built in the 2026-12-01 redesign).
// Longest first, so "cell membrane" wins over "cell"; whole words only.
function withExplainedWords(p: string, matcher: RegExp | null, byWord: Map<string, Term>, onTap: (t: Term) => void, style: object): ReactNode {
  if (!matcher) return p
  const out: ReactNode[] = []
  let last = 0
  matcher.lastIndex = 0
  for (let m = matcher.exec(p); m; m = matcher.exec(p)) {
    const term = byWord.get(m[0].toLowerCase())
    if (!term) continue
    if (m.index > last) out.push(p.slice(last, m.index))
    out.push(
      <Text key={m.index} onPress={() => { haptic.tap(); onTap(term) }} style={style}
        accessibilityRole="button" accessibilityHint="Shows what this word means">{m[0]}</Text>,
    )
    last = m.index + m[0].length
  }
  if (last < p.length) out.push(p.slice(last))
  return out
}

export default function LectureScreen() {
  const { id, fresh, tab: wanted } = useLocalSearchParams<{ id: string; fresh?: string; tab?: string }>()
  const { limits, profileLoaded } = useAccount()
  const [tab, setTab] = useState<Tab>(TABS.some(t => t.key === wanted) ? wanted as Tab : 'notes')
  // Parts stay in place once opened, so an answer on its way is not lost by
  // looking at the notes meanwhile.
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set([tab]))
  const show = (t: Tab) => { capture('lecture_tab_opened', { tab: t, platform: 'ios' }); setTab(t); setVisited(v => new Set([...v, t])) }
  const made = useSyncExternalStore(subscribeNotes, () => notesState(id))
  const { c, font, size, prefs } = usePrefs()
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [terms, setTerms] = useState<Term[]>([])
  const [marks, setMarks] = useState<Mark[]>([])
  const [showTranscript, setShowTranscript] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const [missing, setMissing] = useState(false)
  const [explain, setExplain] = useState<Term | null>(null)
  const byWord = useMemo(() => new Map(terms.map(t => [t.term.toLowerCase(), t])), [terms])
  const matcher = useMemo(() => {
    const words = [...terms].map(t => t.term.trim()).filter(w => w.length > 1).sort((a, b) => b.length - a.length)
    // Word boundaries, not lookbehind or Unicode classes: plain enough for
    // every Hermes version, and lecture terms are English.
    return words.length ? new RegExp(`\\b(${words.map(escapeRe).join('|')})\\b`, 'gi') : null
  }, [terms])

  const load = useCallback(async () => {
    const [{ data: s }, { data: t }, { data: m }] = await Promise.all([
      supabase.from('sessions').select('id, name, subject, started_at, ended_at, synopsis, transcript, capture_mode, summary').eq('id', id).maybeSingle(),
      supabase.from('terms').select('id, term, definition, created_at').eq('session_id', id).order('created_at'),
      supabase.from('session_marks').select('at_ms, transcript_offset').eq('session_id', id).order('at_ms'),
    ])
    if (!s) { setMissing(true); return }
    setLecture(s as Lecture)
    setTerms((t as Term[]) ?? [])
    setMarks((m as Mark[]) ?? [])
  }, [id])

  useEffect(() => { void load(); void markOpened(id) }, [load, id])

  // The summary is written a few seconds after a recording stops. Look again
  // a couple of times rather than showing an empty space forever.
  useEffect(() => {
    if (!fresh || lecture?.synopsis || !terms.length) return
    const t = setTimeout(() => { void load() }, 6000)
    return () => clearTimeout(t)
  }, [fresh, lecture?.synopsis, terms.length, load])

  if (missing) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Header />
        <T tone="muted" style={{ marginTop: 24 }}>This lecture could not be found. It may have been deleted.</T>
      </Screen>
    )
  }
  if (!lecture || !profileLoaded) return <Loading />

  // Older than the plan opens. Nothing is deleted, and words stay free.
  const locked = limits.historyDays != null && Date.parse(lecture.started_at) < Date.now() - limits.historyDays * 86_400_000
  const hasNotes = !!lecture.summary || made.status === 'done'

  const t0 = new Date(lecture.started_at).getTime()
  const mins = minutes(lecture)
  const paras = lecture.transcript ? paragraphs(lecture.transcript) : []

  const saveName = async () => {
    const value = name.trim() || null
    const { error } = await supabase.from('sessions').update({ name: value }).eq('id', lecture.id)
    if (!reportWriteFailure('session.name', error)) setLecture({ ...lecture, name: value })
    setRenaming(false)
  }

  const remove = () => {
    Alert.alert('Delete this lecture?', 'Its transcript, summary and words will be deleted. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('sessions').delete().eq('id', lecture.id)
        if (!reportWriteFailure('session.delete', error)) router.back()
      } },
    ])
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header />

      {renaming ? (
        <View style={{ gap: 10, marginTop: 8 }}>
          <Input value={name} onChangeText={setName} autoFocus placeholder={lectureTitle(lecture)} placeholderTextColor={c.fgFaint}
            onSubmitEditing={saveName} returnKeyType="done" accessibilityLabel="Lecture name"
            style={{ backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, padding: 14, color: c.fg, fontFamily: font(600), fontSize: size(18) }} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Save" onPress={saveName} style={{ flex: 1, minHeight: 44 }} />
            <Button kind="quiet" label="Cancel" onPress={() => setRenaming(false)} style={{ minHeight: 44 }} />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 14 }}>
          <T size={30} weight={700} style={{ flex: 1, letterSpacing: -0.6 }}>{lectureTitle(lecture)}</T>
          <Pressable onPress={() => { setName(lecture.name ?? ''); setRenaming(true) }} hitSlop={10} accessibilityRole="button"
            accessibilityLabel="Rename this lecture" style={{ paddingTop: 10 }}>
            <T size={15} weight={600} tone="accent">Rename</T>
          </Pressable>
        </View>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
        {[new Date(lecture.started_at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          mins ? `${mins} min` : null, terms.length ? `${terms.length} new ${terms.length === 1 ? 'word' : 'words'}` : null].filter(Boolean).map(label => (
          <View key={label as string} style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: c.surface2, borderWidth: c.dark ? 1 : 0, borderColor: c.border }}>
            <T size={13} weight={600} tone="muted">{label}</T>
          </View>
        ))}
      </View>

      {locked ? (
        <>
          <Card style={{ marginTop: 24, padding: 20, gap: 12 }}>
            <T size={17} weight={700}>This lecture is older than your free plan opens</T>
            <T tone="muted">Free opens the last {limits.historyDays} days. Nothing has been deleted, and Pro opens every lecture. Its words are still in your glossary.</T>
            <Button label="See Pro" onPress={() => seePro('lecture_locked')} />
          </Card>
        </>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginTop: 18, marginHorizontal: -20, flexGrow: 0 }}
            contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 4 }} accessibilityRole="tablist" accessibilityLabel="Parts of this lecture">
            {TABS.map(t => <Chip key={t.key} label={t.label} selected={tab === t.key} onPress={() => show(t.key)} />)}
          </ScrollView>
          <View style={{ display: tab === 'notes' ? 'flex' : 'none' }}>
      <SectionLabel>Summary</SectionLabel>
      {lecture.synopsis ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <T style={{ flex: 1 }}>{lecture.synopsis}</T>
            <ReadAloud text={lecture.synopsis} label="Read the summary aloud" />
          </View>
          <T size={13} tone="muted" style={{ marginTop: 10 }}>Written automatically. Check anything important against your course materials.</T>
        </Card>
      ) : (
        <T tone="muted">
          {fresh && terms.length ? 'Your summary is being written. It will appear here in a moment.'
            : terms.length ? 'No summary for this lecture. Summaries need permission to keep the recording, which you can add in Settings.'
            : 'No new words came up in this lecture, so there is nothing to summarise.'}
        </T>
      )}

      <LectureNotes sessionId={lecture.id} title={lectureTitle(lecture)} transcript={lecture.transcript} saved={lecture.summary} language={prefs.lectureLanguage} />

      {marks.length > 0 && (
        <>
          <SectionLabel>{marks.length === 1 ? 'The moment you marked' : `Moments you marked (${marks.length})`}</SectionLabel>
          <View style={{ gap: 10 }}>
            {marks.map((m, i) => {
              const text = lecture.transcript ? excerpt(lecture.transcript, m.transcript_offset) : null
              const near = terms.filter(t => {
                const d = new Date(t.created_at).getTime() - (t0 + m.at_ms)
                return d >= -TERM_WINDOW_BEFORE_MS && d <= TERM_WINDOW_AFTER_MS
              }).slice(0, 4)
              return (
                <Card key={i} style={{ borderColor: c.accentBorder, backgroundColor: c.accentSoft }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <T size={13} weight={700} tone="accent">At {clockFromMs(m.at_ms)}</T>
                    {text ? <ReadAloud text={text.replace(/…/g, '')} label={`Read the moment at ${clockFromMs(m.at_ms)} aloud`} /> : null}
                  </View>
                  {text ? <T size={15}>{text}</T> : <T size={13} tone="muted">The transcript for this lecture wasn’t saved, so only the time is shown.</T>}
                  {near.length > 0 && (
                    <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border, gap: 6 }}>
                      <T size={12} tone="faint">Words explained around then</T>
                      {near.map(t => <T key={t.id} size={14}><T size={14} weight={700}>{t.term}</T>: {t.definition}</T>)}
                    </View>
                  )}
                </Card>
              )
            })}
          </View>
        </>
      )}

          </View>
          {visited.has('ask') ? (
            <View style={{ display: tab === 'ask' ? 'flex' : 'none' }}>
              {lecture.transcript ? <Ask sessionId={lecture.id} /> : <T tone="muted" style={{ marginTop: 20 }}>The transcript for this lecture was not saved, so there is nothing to ask.</T>}
            </View>
          ) : null}
          {visited.has('quiz') ? (
            <View style={{ display: tab === 'quiz' ? 'flex' : 'none' }}>
              {hasNotes ? <Quiz sessionId={lecture.id} /> : <T tone="muted" style={{ marginTop: 20 }}>A quiz is made from the lecture’s notes. Make them first, on the Notes tab.</T>}
            </View>
          ) : null}
          <View style={{ display: tab === 'words' ? 'flex' : 'none' }}>
      {terms.length > 0 && (
        <>
          <ListGroup style={{ marginTop: 20 }}>
            {terms.map(t => (
              <View key={t.id} style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 12 }}>
                <View style={{ flex: 1 }}>
                  <T weight={700}>{t.term}</T>
                  <T size={15} tone="muted" style={{ marginTop: 2 }}>{t.definition}</T>
                </View>
                <ReadAloud text={`${t.term}. ${t.definition}`} />
              </View>
            ))}
          </ListGroup>
        </>
      )}
      {!terms.length ? <T tone="muted" style={{ marginTop: 20 }}>No new words came up in this lecture.</T> : null}
          </View>
          <View style={{ display: tab === 'transcript' ? 'flex' : 'none' }}>
      {lecture.transcript ? (
        <View style={{ marginTop: 20 }}>
          <Card style={{ gap: 14 }}>
            {(showTranscript ? paras : paras.slice(0, 2)).map((p, i) => (
              <T key={i} size={16}>
                {withExplainedWords(p, matcher, byWord, setExplain, { fontFamily: font(700), color: c.accent, backgroundColor: c.accentSoft })}
              </T>
            ))}
            {matcher ? <T size={13} tone="muted">Words in purple were explained during the lecture. Tap one to see it again.</T> : null}
          </Card>
          {paras.length > 2 ? (
            <Button kind="quiet" label={showTranscript ? 'Show less' : 'Show the whole transcript'} onPress={() => setShowTranscript(s => !s)} />
          ) : null}
        </View>
      ) : (
        <T tone="muted" style={{ marginTop: 20 }}>
          Not saved. Transcripts are kept when your lecturer has said yes to recording this module, or when you have told us about a support need. You can add either in Settings.
        </T>
      )}

          </View>
        </>
      )}

      <ListGroup style={{ marginTop: 32 }}>
        <ListRow title="Delete this lecture" tone="danger" onPress={remove} chevron={false} />
      </ListGroup>

      <Modal visible={!!explain} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setExplain(null)}>
        {explain ? (
          <View style={{ flex: 1, backgroundColor: c.bg, padding: 24, gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <T size={26} weight={700} tone="accent" style={{ flex: 1 }}>{explain.term}</T>
              <Pressable onPress={() => setExplain(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close"
                style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.fill }}>
                <CloseIcon color={c.fgMuted} />
              </Pressable>
            </View>
            <T size={18}>{explain.definition}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
              <ReadAloud text={`${explain.term}. ${explain.definition}`} />
              <T size={13} tone="muted">Explained automatically, so it can be wrong. Check anything important.</T>
            </View>
          </View>
        ) : null}
      </Modal>
    </Screen>
  )
}

function Header() {
  const { c } = usePrefs()
  return (
    <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back"
      style={({ pressed }) => ({
        width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginTop: 8, alignSelf: 'flex-start',
        backgroundColor: c.surface, borderWidth: c.dark ? 1 : 0, borderColor: c.border, transform: [{ scale: pressed ? 0.94 : 1 }],
        shadowColor: '#1E1433', shadowOpacity: c.dark ? 0 : 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
      })}>
      <BackIcon color={c.accent} />
    </Pressable>
  )
}
