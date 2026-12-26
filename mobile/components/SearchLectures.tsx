// Search across every lecture, at the top of the Lectures tab. As
// web/components/SearchLectures.tsx. It runs on this phone: what is typed is
// never sent or recorded anywhere.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { supabase as sb } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { usePrefs } from '../lib/prefs'
import { capture } from '../lib/analytics'
import { day } from '../lib/format'
import { seePro } from '../lib/studyTools'
import { groundedNotes, parseNotes, type NotesSection } from '../lib/shared/lectureNotes'
import { readEdit } from '../lib/shared/noteEdits'
import { readAll } from '../lib/shared/readAll'
import { prepare, searchLectures, type Marks, type SearchDoc, type SearchTab } from '../lib/shared/searchLectures'
import { Button, Card, Input, T } from './ui'
import { Link, useBox } from './bits'

interface Row { id: string; name: string | null; subject: string | null; started_at: string; summary: string | null }
const TAB_NAMES: Record<SearchTab, string> = { notes: 'Notes', words: 'Words', transcript: 'Transcript' }
// Transcripts can be 150,000 characters: a few at a time, so results start
// arriving on a slow connection.
const BATCH = 5
const SHOWN = 20

function Marked({ text, marks }: { text: string; marks: Marks }) {
  const { c } = usePrefs()
  return (
    <>
      {marks.map(([s, e], i) => [text.slice(marks[i - 1]?.[1] ?? 0, s), <T key={i} weight={700} style={{ backgroundColor: c.accentSoft }}>{text.slice(s, e)}</T>])}
      {text.slice(marks[marks.length - 1]?.[1] ?? 0)}
    </>
  )
}

/** version: changes when a lecture is renamed, added or deleted, so it is read again. */
export function SearchLectures({ version, onActive }: { version: string; onActive: (searching: boolean) => void }) {
  const { session, limits } = useAccount()
  const uid = session?.user.id, historyDays = limits.historyDays
  const box = useBox()
  const [text, setText] = useState('')
  const query = useDeferredValue(text)
  const [docs, setDocs] = useState<SearchDoc[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [state, setState] = useState<'idle' | 'reading' | 'ready' | 'failed'>('idle')
  const [attempt, setAttempt] = useState(0)
  const [shown, setShown] = useState(SHOWN)
  // Nothing is read until the first letter. A transcript already read is kept.
  const [wanted, setWanted] = useState(false)
  const have = useRef(new Map<string, string | null>())
  const searching = text.trim() !== ''

  useEffect(() => {
    if (!wanted || !uid) return
    let gone = false
    void (async () => {
      setState('reading'); setDocs([]); setTotal(null)
      const [rows, words, edits] = await Promise.all([
        readAll<Row>((a, b) => sb.from('sessions').select('id, name, subject, started_at, summary').eq('user_id', uid).order('started_at', { ascending: false }).order('id').range(a, b), 200),
        readAll<{ session_id: string; term: string; definition: string }>((a, b) => sb.from('terms').select('session_id, term, definition').eq('user_id', uid).not('session_id', 'is', null).order('id').range(a, b)),
        readAll<{ session_id: string; doc: unknown }>((a, b) => sb.from('note_edits').select('session_id, doc').order('session_id').range(a, b), 200),
      ])
      if (gone) return
      if (!rows || !words || !edits) { setState('failed'); return }
      setTotal(rows.length)
      const wordsOf = new Map<string, { term: string; definition: string }[]>()
      for (const w of words) { const l = wordsOf.get(w.session_id); if (l) l.push(w); else wordsOf.set(w.session_id, [w]) }
      const editOf = new Map(edits.map(e => [e.session_id, readEdit(e.doc)]))
      const cutoff = historyDays == null ? 0 : Date.now() - historyDays * 86_400_000
      const asPoints = (s: NotesSection[]) => s.flatMap(x => x.heading ? [x.heading, ...x.points] : x.points)
      let done: SearchDoc[] = []
      for (let i = 0; i < rows.length; i += BATCH) {
        const batch = rows.slice(i, i + BATCH), missing = batch.filter(r => !have.current.has(r.id)).map(r => r.id)
        if (missing.length) {
          const { data, error } = await sb.from('sessions').select('id, transcript').in('id', missing)
          if (gone) return
          if (error) { setState('failed'); return }
          for (const r of data ?? []) have.current.set(r.id, r.transcript)
        }
        for (const r of batch) {
          const transcript = have.current.get(r.id) ?? null, notes = parseNotes(r.summary)
          const sections = editOf.get(r.id) ?? (notes ? groundedNotes(notes, transcript) : [])
          done = [...done, prepare({
            id: r.id, title: r.name || r.subject || 'Lecture', module: r.name ? r.subject : null, startedAt: r.started_at,
            locked: Date.parse(r.started_at) < cutoff, notes: asPoints(sections), words: wordsOf.get(r.id) ?? [], transcript,
          })]
          // Let typing through: a long lecture takes a moment to get ready.
          await new Promise(res => setTimeout(res, 0))
          if (gone) return
        }
        setDocs(done)
      }
      setState('ready')
    })().catch(() => { if (!gone) setState('failed') })
    return () => { gone = true }
  }, [wanted, attempt, version, historyDays, uid])

  const result = useMemo(() => searchLectures(docs, query), [docs, query])
  useEffect(() => { onActive(searching) }, [searching, onActive])
  // How it went, never what was asked.
  useEffect(() => {
    if (!result || state !== 'ready') return
    const t = setTimeout(() => capture('lectures_searched', { found: result.hits.length, locked: result.locked, respelled: result.respelled.length > 0, lectures: docs.length, platform: 'ios' }), 1500)
    return () => clearTimeout(t)
  }, [result, state, docs.length])

  const change = (v: string) => { setText(v); setShown(SHOWN); if (v.trim()) setWanted(true) }
  const n = result?.hits.length ?? 0
  const status = !searching || state === 'failed' ? ''
    : !result && query.trim() ? 'Keep typing to search.'
    : state !== 'ready' ? `${n ? `${n} found so far. ` : ''}Looking through your lectures${total ? `, ${docs.length} of ${total}` : ''}…`
    : n ? `${n} ${n === 1 ? 'lecture' : 'lectures'}` : result?.locked ? 'Nothing in your recent lectures.' : 'Nothing found. Try fewer words, or another spelling.'
  const open = (id: string, tab?: SearchTab) => router.push({ pathname: '/session/[id]', params: tab && tab !== 'notes' ? { id, tab } : { id } })

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Input value={text} onChangeText={change} maxLength={200} placeholder="Search your lectures" accessibilityLabel="Search your lectures" returnKeyType="search" autoCorrect={false} style={[box, { flex: 1 }]} />
        {text ? <Link label="Clear" onPress={() => change('')} /> : null}
      </View>
      {searching ? (
        <>
          <View accessibilityLiveRegion="polite" style={{ gap: 4 }}>
            {status ? <T size={13} tone="muted">{status}</T> : null}
            {(n ? result!.respelled : []).map(r => <T key={r.asked} size={13} tone="muted">No lecture has “{r.asked}”. Showing {r.used.map(u => `“${u}”`).join(', ')}.</T>)}
          </View>
          {state === 'failed' ? (
            <View style={{ gap: 10 }}>
              <T>{docs.length ? 'Some lectures could not be searched.' : 'Your lectures could not be searched just now.'}</T>
              <Button kind="secondary" label="Try again" onPress={() => setAttempt(a => a + 1)} />
            </View>
          ) : null}
          {result?.hits.slice(0, shown).map(h => (
            <Card key={h.id}>
              <Pressable onPress={() => open(h.id)} accessibilityRole="button" accessibilityLabel={`${h.title}, ${day(h.startedAt)}`} style={{ minHeight: 44 }}>
                <T size={17} weight={700}><Marked text={h.title} marks={h.titleMarks} /></T>
                <T size={13} tone="muted">{day(h.startedAt)}{h.module ? ` · ${h.module}` : ''}</T>
              </Pressable>
              {h.lines.map((l, i) => (
                <Pressable key={i} onPress={() => open(h.id, l.tab)} accessibilityRole="button" style={{ paddingVertical: 8, minHeight: 44 }}>
                  <T size={12} weight={600} tone="accent">{TAB_NAMES[l.tab]}</T>
                  <T size={14}><Marked text={l.text} marks={l.marks} /></T>
                </Pressable>
              ))}
              {h.more > 0 ? <T size={12} tone="muted">and {h.more} more {h.more === 1 ? 'place' : 'places'} in this lecture</T> : null}
            </Card>
          ))}
          {n > shown ? <Button kind="secondary" label="Show more" onPress={() => setShown(s => s + SHOWN)} /> : null}
          {result?.locked ? (
            <View>
              <T size={14} tone="muted">{result.locked} older {result.locked === 1 ? 'lecture also matches' : 'lectures also match'}. Free shows the last {historyDays} days, and Pro shows them all.</T>
              <Link label="See Pro" onPress={() => seePro('search_locked')} />
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  )
}
