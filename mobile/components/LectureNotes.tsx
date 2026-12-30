// A lecture's notes on the iPhone, as web/components/LectureNotes.tsx: shown
// when they exist, offered when they could be made, nothing when there is no
// transcript to make them from. Only points the transcript supports are shown
// (lib/shared/lectureNotes.ts), plus the lecturer's own words on dates and
// exams, which are worked out on the phone and so are free.
//
// The student can change their notes: their own version is what is shown,
// saved to a file and shared, and is never checked against the transcript
// (lib/shared/noteEdits.ts).
//
// Out of free notes, it says when more arrive and offers Pro, which is sold
// through Apple in-app purchase (app/pro.tsx). Never a link to the web.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Alert, Share, View } from 'react-native'
import { router } from 'expo-router'
import { usePrefs } from '../lib/prefs'
import { radius } from '../lib/theme'
import { capture } from '../lib/analytics'
import { freeNotesLeft, makeNotes, notesState, subscribeNotes, type NotesFailure } from '../lib/notes'
import { groundedNotes, notesAsText, parseNotes, reminders, NOTES_MIN_CHARS } from '../lib/shared/lectureNotes'
import { LIMITS } from '../lib/shared/entitlementRules'
import { tidy } from '../lib/shared/noteEdits'
import { makeSourceFinder, type NoteSource } from '../lib/shared/noteSource'
import { supabase } from '../lib/supabase'
import { useNoteEdits } from '../lib/useNoteEdits'
import { shareAsPdf, shareAsWord, withDateAndWords } from '../lib/files'
import { AddToGroup } from './groups/AddToGroup'
import { makeShareLink, stopShareLink, TAKEN_DOWN } from '../lib/shareLink'
import { NotePoint, NoteVersions } from './lecture/NoteExtras'
import { NotesEditor } from './lecture/NotesEditor'
import { Link } from './bits'
import { Button, Card, ListGroup, ListRow, ReadAloud, SectionLabel, T } from './ui'

const FAILED: Record<Exclude<NotesFailure, 'free_limit'>, string> = {
  too_short: 'This lecture is too short to make notes from.',
  busy: 'Too many notes at once. Try again in a few minutes.',
  failed: 'The notes could not be made. Try again.',
}

const nextMonth = () => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
}

export function LectureNotes({ sessionId, title, transcript, saved, language }: {
  sessionId: string; title: string; transcript: string | null; saved: string | null; language?: string | null
}) {
  const { c } = usePrefs()
  const [left, setLeft] = useState<number | null | undefined>(undefined)   // null: unlimited
  const state = useSyncExternalStore(subscribeNotes, () => notesState(sessionId))
  const { state: edits, store } = useNoteEdits(sessionId)
  const [editing, setEditing] = useState(false)
  const [closing, setClosing] = useState(false)
  const [other, setOther] = useState(false)       // a shorter or translated version is showing
  const [menu, setMenu] = useState(false)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState<'word' | 'pdf' | 'link' | null>(null)
  const [msg, setMsg] = useState('')
  const [shareId, setShareId] = useState<string | null>(null)
  const [takenDown, setTakenDown] = useState(false)

  useEffect(() => {
    let gone = false
    void supabase.from('shared_notes').select('id, hidden_at').eq('session_id', sessionId).maybeSingle()
      .then(({ data }) => { if (!gone) { setTakenDown(!!data?.hidden_at); setShareId(data && !data.hidden_at ? data.id as string : null) } })
    return () => { gone = true }
  }, [sessionId])

  useEffect(() => {
    let cancelled = false
    freeNotesLeft().then(n => { if (!cancelled) setLeft(n) }).catch(() => { if (!cancelled) setLeft(null) })
    return () => { cancelled = true }
  }, [sessionId, state.status])

  const raw = state.status === 'done' ? state.raw : saved
  const notes = useMemo(() => parseNotes(raw), [raw])
  const sections = useMemo(() => (notes ? groundedNotes(notes, transcript) : []), [notes, transcript])
  const remind = useMemo(() => reminders(transcript), [transcript])
  const edited = edits.sections !== null
  const shown = useMemo(() => (edits.sections ? tidy(edits.sections) : sections), [edits.sections, sections])
  // Points still in the notes' own words. The student's lines were not said by
  // the lecturer, so they are never sent looking for where they were.
  const madePoints = useMemo(() => new Set(sections.flatMap(x => x.points)), [sections])
  const finder = useRef<{ for: string; find: (p: string) => NoteSource | null } | null>(null)
  const findSource = (point: string) => {
    if (!transcript) return null
    if (finder.current?.for !== transcript) finder.current = { for: transcript, find: makeSourceFinder(transcript) }
    return finder.current.find(point)
  }

  const chars = (transcript ?? '').trim().length
  // Said, not left blank: a first test lecture is nearly always this short.
  if (!notes && chars < NOTES_MIN_CHARS) return chars ? <T tone="muted" style={{ marginTop: 16 }}>This lecture is too short for notes. They need about two minutes of talking.</T> : null

  const reminderBox = remind.length > 0 ? (
    <View style={{ marginTop: 18, padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: c.accentBorder, backgroundColor: c.accentSoft, gap: 8 }}>
      <View accessibilityRole="header"><T size={13} weight={600} tone="accent">Dates and reminders, in the lecturer’s words</T></View>
      {remind.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
          <T size={16} tone="accent">•</T>
          <T size={16} selectable style={{ flex: 1 }}>{r}</T>
        </View>
      ))}
    </View>
  ) : null

  if (notes && (sections.length > 0 || remind.length > 0 || edited)) {
    const text = notesAsText(title, shown, remind, edited)
    const sendText = async () => {
      try {
        const r = await Share.share({ message: text, title })
        if (r.action === Share.sharedAction) capture('lecture_notes_copied', { platform: 'ios', via: 'share' })
      } catch { /* the notes are still on screen */ }
    }
    const save = async (kind: 'word' | 'pdf') => {
      if (busy) return
      setBusy(kind); setMsg('')
      try {
        const file = await withDateAndWords(sessionId, { title, sections: shown, reminders: remind, edited })
        await (kind === 'word' ? shareAsWord(file) : shareAsPdf(file))
        capture('lecture_notes_saved', { kind, edited, words: file.words.length, platform: 'ios' })
      } catch (e) { console.error('[demist] saving notes:', e); setMsg('These notes could not be saved. Check your connection and try again.') } finally { setBusy(null) }
    }
    const shareLink = async () => {
      if (busy) return
      setBusy('link'); setMsg('')
      try {
        // The server copies what is saved, so unsaved changes land first.
        if (!await store.flush()) { setMsg('Your changes are not saved yet, so these notes were not shared. Try again.'); return }
        const r = await makeShareLink(sessionId)
        if ('problem' in r) { setMsg(r.problem); return }
        setShareId(r.id)
        try { await Share.share({ message: `My notes from ${title}, made with Demist`, url: r.url }) } catch { /* closed */ }
      } finally { setBusy(null) }
    }
    // The server adds what is saved, so unsaved changes land first.
    const addToGroup = async () => {
      setMsg('')
      if (!await store.flush()) { setMsg('Your changes are not saved yet, so these notes were not added. Try again.'); return }
      setAdding(true)
    }
    const stop = async () => {
      if (await stopShareLink(sessionId)) { setShareId(null); setMsg('Stopped sharing. The link no longer works.') } else setMsg('Could not stop sharing. Try again.')
    }
    const done = async () => {
      setClosing(true)
      const ok = await store.flush()
      setClosing(false)
      // With no connection the typing is safe on this phone and keeps being
      // retried, so the student is not held here. Anything else needs them.
      const now = store.state()
      if (!ok && !(now.status === 'failed' && now.kept)) return
      capture('lecture_notes_edited', { points: shown.reduce((n, x) => n + x.points.length, 0), own: shown.flatMap(x => x.points).filter(p => !madePoints.has(p)).length, platform: 'ios' })
      setEditing(false)
    }
    const askRevert = () => Alert.alert('Go back to the original notes?', 'Your changes, and any lines you added, will be deleted for good.', [
      { text: 'Keep my changes', style: 'cancel' },
      { text: 'Go back', style: 'destructive', onPress: () => { void store.revert().then(ok => {
        if (ok) { capture('lecture_notes_reverted', { platform: 'ios' }); setEditing(false) }
        else if (store.state().status !== 'conflict') setMsg('That did not work, so your changes are still here. Try again.')
      }) } },
    ])
    const status = edits.status
    const trouble = status === 'conflict' || status === 'failed' || status === 'too_long'
    const canShare = shown.some(x => x.points.length > 0)
    return (
      <>
        {/* The section label carries the actions, so the notes start at
            the top of the card. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 20, marginBottom: 2, marginHorizontal: 4 }}>
          <View style={{ flex: 1 }}><T size={13} weight={600} tone="muted" accessibilityRole="header">{editing ? 'Editing your notes' : 'Notes'}</T></View>
          {editing ? (
            <>
              <T size={13} tone="muted">{status === 'saved' ? 'Saved' : status === 'unsaved' || status === 'saving' ? 'Saving…' : trouble ? 'Not saved' : ''}</T>
              <Link label={closing ? 'Saving…' : 'Done'} disabled={closing} onPress={() => void done()} />
            </>
          ) : (
            <>
              <ReadAloud text={text} label="Read these notes aloud" />
              <Link label="Edit" accessibilityLabel="Edit these notes" disabled={edits.phase !== 'ready'} onPress={() => { capture('lecture_notes_edit_opened', { again: edited, platform: 'ios' }); setMenu(false); setEditing(true) }} />
              <Link label="Save or share" onPress={() => { setMenu(!menu); setMsg('') }} />
            </>
          )}
        </View>
        {menu && !editing ? (
          <ListGroup style={{ marginBottom: 12 }} footer={shareId ? 'Anyone with the link can read these notes, not your transcript. If you change them, share again to update what they see.' : undefined}>
            <ListRow title="Send as text" onPress={() => void sendText()} chevron={false} />
            <ListRow title="Word document" detail={busy === 'word' ? 'Making it…' : undefined} onPress={() => void save('word')} chevron={false} />
            <ListRow title="PDF" detail={busy === 'pdf' ? 'Making it…' : undefined} onPress={() => void save('pdf')} chevron={false} />
            {canShare ? <ListRow title="Add to a group" onPress={() => void addToGroup()} chevron={false} /> : null}
            {canShare ? <ListRow title="Link for classmates" detail={busy === 'link' ? 'Making it…' : undefined} onPress={() => void shareLink()} chevron={false} /> : null}
            {shareId ? <ListRow title="Stop sharing the link" onPress={() => void stop()} chevron={false} /> : null}
          </ListGroup>
        ) : null}
        {adding ? <AddToGroup sessionId={sessionId} onClose={() => setAdding(false)} /> : null}
        {msg || (takenDown && menu) ? <View accessibilityLiveRegion="polite" style={{ marginHorizontal: 4, marginBottom: 10 }}><T size={14}>{msg || TAKEN_DOWN}</T></View> : null}
        {edits.phase === 'failed' ? (
          <Card style={{ marginBottom: 12 }}>
            <T size={14}>We could not check whether you have changed these notes, so this is the original.</T>
            <Link label="Try again" onPress={() => void store.load()} />
          </Card>
        ) : null}
        {trouble ? (
          <Card style={{ marginBottom: 12, backgroundColor: c.accentSoft, shadowOpacity: 0 }}>
            {status === 'conflict' ? (
              <View style={{ gap: 10 }}>
                <T>These notes were also changed somewhere else, such as another device. Which would you like to keep?</T>
                <T size={13} weight={600} tone="muted">The other version starts:</T>
                <T size={14} tone="muted" numberOfLines={8}>{(edits.theirs ?? sections).map(x => [x.heading, ...x.points.map(p => `• ${p}`)].filter(Boolean).join('\n')).join('\n') || 'It is empty.'}</T>
                <Button kind="secondary" label="Keep what is on this screen" onPress={() => void store.settle('mine')} style={{ minHeight: 44 }} />
                <Button kind="secondary" label="Use the other version" onPress={() => void store.settle('theirs')} style={{ minHeight: 44 }} />
              </View>
            ) : status === 'too_long' ? <T>These notes are too long to save. Delete something, and they will save again.</T> : (
              <>
                <T>Not saved. What you typed is kept on this phone, and we will keep trying.</T>
                <Link label="Try again" onPress={() => void store.flush()} />
              </>
            )}
          </Card>
        ) : null}
        <Card style={{ padding: 20 }}>
          {editing ? (
            <>
              <NotesEditor key={edits.version} start={shown} onChange={x => store.change(x, sections)} />
              <Button label={closing ? 'Saving…' : 'Done'} loading={closing} onPress={() => void done()} style={{ marginTop: 16, minHeight: 48 }} />
              {edited ? <Button kind="quiet" label="Go back to the original" onPress={askRevert} style={{ minHeight: 44 }} /> : null}
            </>
          ) : (
            <>
              <NoteVersions sessionId={sessionId} sections={shown} onOther={setOther} />
              {shown.length === 0 && edited ? <><T tone="muted">You have deleted everything here.</T><Link label="Go back to the original" onPress={askRevert} /></> : null}
              {/* Reading size, like the transcript: these are what a student
                  revises from, so they are set for reading, not scanning. */}
              <View style={{ gap: 22, display: other ? 'none' : 'flex' }}>
                {shown.map((x, i) => (
                  <View key={i} style={{ gap: 10 }}>
                    {x.heading ? <T size={20} weight={700} accessibilityRole="header" style={{ letterSpacing: -0.3 }}>{x.heading}</T> : null}
                    {x.points.map((p, j) => <NotePoint key={`${j}:${p}`} sessionId={sessionId} point={p} source={transcript && madePoints.has(p) ? () => findSource(p) : null} />)}
                  </View>
                ))}
              </View>
            </>
          )}
          {reminderBox}
          <T size={13} tone="faint" style={{ marginTop: 16 }}>Made automatically from the transcript{edited ? ', then changed by you' : ''}. Check anything important against your lecture.</T>
        </Card>
      </>
    )
  }

  const limit = LIMITS.free.notesPerMonth ?? 3
  const outOfFree = left === 0 || (state.status === 'failed' && state.reason === 'free_limit')
  const working = state.status === 'working'
  const note =
    working ? 'Reading your lecture. This takes a few seconds, and you can leave this screen.'
      : state.status === 'failed' && state.reason !== 'free_limit' ? FAILED[state.reason]
        : outOfFree ? `You have used this month’s ${limit} free notes. More arrive on ${nextMonth()}.`
          : 'Written from your saved transcript, which is sent to our server to write them.'

  return (
    <>
      <SectionLabel>Notes</SectionLabel>
      <Card style={{ padding: 20 }}>
        <View accessibilityRole="header"><T size={17} weight={700}>Full lecture notes</T></View>
        {typeof left === 'number' && left > 0 ? <T size={13} weight={600} tone="accent" style={{ marginTop: 2 }}>{left} of {limit} free left this month</T> : null}
        <T size={15} tone="muted" style={{ marginTop: 6 }}>{note}</T>
        {!outOfFree && (
          <Button label={working ? 'Making notes…' : 'Make notes'} loading={working} disabled={left === undefined}
            onPress={() => { void makeNotes({ sessionId, transcriptChars: chars, language }) }} style={{ marginTop: 12, minHeight: 48 }} />
        )}
        {outOfFree && (
          <Button kind="secondary" label="Notes for every lecture with Pro" onPress={() => { capture('pro_cta_tapped', { from: 'notes_limit' }); router.push('/pro') }} style={{ marginTop: 12, minHeight: 48 }} />
        )}
        {reminderBox}
      </Card>
    </>
  )
}
