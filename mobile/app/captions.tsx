// Captions from a recorded lecture, as web/components/CaptionImport.tsx: the
// file is read on this phone (lib/shared/captions.ts), then its text goes to
// the same server function as the website's. One lecture per file, one at a
// time; a bad file never stops the rest.
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { SUPABASE_URL, supabase } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { capture } from '../lib/analytics'
import { pickFiles, type Picked } from '../lib/files'
import { autoNotes, notesState } from '../lib/notes'
import { captionDocx, captionFile, CAPTION_PROBLEMS, type CaptionResult } from '../lib/shared/captions'
import { Button, ListGroup, ModalBar, Screen, T, Title } from '../components/ui'
import { Link } from '../components/bits'

const KINDS = /\.(vtt|srt|txt|docx)$/i
const MAX_FILES = 10
const MAX_BYTES = 15 * 1024 * 1024
// How much text is searched for words (process-text-upload).
const WORDS_FROM_CHARS = 105_000
// Two hours of captions take a minute or so; past this something is stuck.
const TIMEOUT_MS = 150_000

type Status = 'waiting' | 'reading' | 'words' | 'notes' | 'done' | 'failed'
interface Item { key: string; name: string; status: Status; message?: string; sessionId?: string; terms?: number; notes?: boolean; long?: boolean }
const ERRORS: Record<string, string> = {
  rate_limited: 'You have reached this hour’s limit for imports. Add the rest in an hour.',
  unauthorized: 'Your sign-in ran out. Sign in again, then try once more.',
  text_too_large: 'This file is too long to add in one go.',
}
// Pointless to try the next file straight after one of these.
const STOPS = new Set(['rate_limited', 'unauthorized'])

async function read(file: Picked): Promise<CaptionResult> {
  const bytes = await file.bytes()
  if (!/\.docx$/i.test(file.name)) return captionFile(bytes)
  const { default: JSZip } = await import('jszip')
  const xml = await (await JSZip.loadAsync(bytes)).files['word/document.xml']?.async('string')
  return xml ? captionDocx(xml) : { ok: false, problem: 'not_text' }
}

export default function Captions() {
  const { profile } = useAccount()
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [notice, setNotice] = useState('')
  const stop = useRef(false)
  // Closing the screen lets the file being added finish, then stops.
  useEffect(() => () => { stop.current = true }, [])

  const send = async (text: string, name: string): Promise<{ session_id: string; term_count: number }> => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('unauthorized')
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/process-text-upload`, {
        method: 'POST', signal: ctl.signal,
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, session_name: name.slice(0, 100), subject: profile?.course?.slice(0, 100) ?? null, year_of_study: profile?.year_of_study ?? null, source: 'transcript_upload' }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error ?? 'failed')
      return data
    } finally { clearTimeout(t) }
  }

  const choose = async () => {
    if (busy) return
    let files: Picked[]
    try { files = await pickFiles(true) } catch (e) { console.error('[demist] picking captions:', e); setNotice('That file could not be opened. Try downloading it again.'); return }
    if (!files.length) return
    const seen = new Set<string>()
    const good = files.filter(f => KINDS.test(f.name) && !seen.has(`${f.name}|${f.size}`) && seen.add(`${f.name}|${f.size}`))
    const batch = good.slice(0, MAX_FILES), wrong = files.filter(f => !KINDS.test(f.name)).length
    setNotice([
      wrong ? `${wrong === 1 ? 'One file was' : `${wrong} files were`} left out. Captions end in .vtt, .srt, .txt or .docx.` : '',
      good.length > MAX_FILES ? `The first ${MAX_FILES} files are being added. Add the others afterwards.` : '',
    ].filter(Boolean).join(' '))
    if (!batch.length) { setItems([]); return }

    const list: Item[] = batch.map((f, i) => ({ key: `${i}|${f.name}`, name: f.name.replace(/\.[^.]+$/, ''), status: 'waiting' }))
    const set = (i: number, change: Partial<Item>) => { list[i] = { ...list[i], ...change }; setItems([...list]) }
    const rest = (from: number, message: string) => { for (let k = from; k < list.length; k++) if (list[k].status === 'waiting') set(k, { status: 'failed', message }) }
    setItems([...list]); setBusy(true); setStopping(false); stop.current = false
    capture('caption_import_started', { files: batch.length, on_device: false, platform: 'ios' })
    const lengths: number[] = []

    for (let i = 0; i < batch.length; i++) {
      if (stop.current) { rest(i, 'Not added. You stopped before this one.'); break }
      const kind = batch[i].name.split('.').pop()!.toLowerCase()
      set(i, { status: 'reading' })
      let got: CaptionResult
      try { got = batch[i].size > MAX_BYTES ? { ok: false, problem: 'not_text' } : await read(batch[i]) } catch { got = { ok: false, problem: 'not_text' } }
      if (!got.ok) {
        set(i, { status: 'failed', message: CAPTION_PROBLEMS[got.problem] })
        capture('caption_import_failed', { kind, reason: got.problem, platform: 'ios' })
        continue
      }
      set(i, { status: 'words' })
      try {
        const r = await send(got.text, list[i].name)
        lengths[i] = got.text.length
        set(i, { status: 'done', sessionId: r.session_id, terms: r.term_count, long: got.text.length > WORDS_FROM_CHARS })
        capture('caption_import_completed', { kind, timed: got.timed, minutes: got.minutes, chars: got.text.length, terms_detected: r.term_count, on_device: false, platform: 'ios' })
      } catch (e) {
        const code = e instanceof Error ? e.message : ''
        set(i, { status: 'failed', message: ERRORS[code] ?? 'This one could not be added. Check your connection, then look in Lectures before you try it again.' })
        capture('caption_import_failed', { kind, reason: ERRORS[code] ? code : 'import_failed', platform: 'ios' })
        if (STOPS.has(code)) { rest(i + 1, ERRORS[code]); break }
      }
    }
    // Notes last, so every lecture is safely saved before the slow part.
    for (let i = 0; i < list.length && !stop.current; i++) {
      const id = list[i].sessionId
      if (!id) continue
      set(i, { status: 'notes' })
      try { await autoNotes(id, lengths[i]) } catch (e) { console.error('[demist] notes after caption import:', e) }
      set(i, { status: 'done', notes: notesState(id).status === 'done' })
    }
    setBusy(false); setStopping(false)
  }

  const done = items.filter(i => i.sessionId).length
  const say = (i: Item) =>
    i.status === 'waiting' ? 'Waiting its turn'
      : i.status === 'reading' ? 'Reading the file'
        : i.status === 'words' ? 'Finding and explaining the difficult words'
          : i.status === 'notes' ? 'Added. Writing notes'
            : i.status === 'failed' ? i.message
              : `Added. ${i.terms === 1 ? '1 word' : `${i.terms ?? 0} words`} explained${i.notes ? ', notes written' : ''}.${i.long ? ' It is a long lecture, so words come from about the first two hours. The whole transcript is there.' : ''}`

  return (
    <Screen>
      <ModalBar label="Done" />
      <Title sub="Missed it, or no time to play it back? Download the captions or transcript from Panopto, Echo360, Zoom, Teams or YouTube and add them here. Each file becomes one lecture.">Add captions</Title>
      <Button label={busy ? 'Adding your lectures' : items.length ? 'Choose more files' : 'Choose caption files'} loading={busy} onPress={() => void choose()} />
      <T size={13} tone="muted" style={{ marginTop: 10 }}>.vtt, .srt, .txt or .docx, up to {MAX_FILES} at once. The text is sent to our server, which finds the words and writes the notes.</T>
      <View accessibilityLiveRegion="polite" style={{ gap: 12, marginTop: 16 }}>
        {notice ? <T>{notice}</T> : null}
        {items.length > 1 ? <T weight={600}>{done} of {items.length} added{busy ? ' so far' : ''}</T> : null}
        {items.length ? (
          <ListGroup>
            {items.map(i => (
              <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
                <View style={{ flex: 1 }}>
                  <T weight={600}>{i.name}</T>
                  <T size={13} tone={i.status === 'failed' ? 'danger' : 'muted'} style={{ marginTop: 2 }}>{say(i)}</T>
                </View>
                {i.sessionId && !busy ? <Link label="Open" accessibilityLabel={`Open ${i.name}`} onPress={() => router.replace({ pathname: '/session/[id]', params: { id: i.sessionId! } })} /> : null}
              </View>
            ))}
          </ListGroup>
        ) : null}
        {busy && items.length > 1 ? <Button kind="secondary" label={stopping ? 'Stopping after this one' : 'Stop after this one'} disabled={stopping} onPress={() => { stop.current = true; setStopping(true) }} /> : null}
      </View>
      <T size={13} tone="muted" style={{ marginTop: 16 }}>The names of who is speaking are taken out where Demist can spot them. Captions are usually made automatically, so check anything important.</T>
    </Screen>
  )
}
