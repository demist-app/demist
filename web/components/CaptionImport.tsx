'use client'

// Captions from a recorded lecture (caption_import): the files Panopto,
// Echo360, Zoom, Teams and YouTube let students download. Read here in the
// page (lib/captions.ts), then sent down exactly the path the Import page
// already uses for text, so on the Windows app the words are found on the
// computer. One lecture per file, one at a time; a bad file never stops the rest.
import { useRef, useState } from 'react'
import Link from 'next/link'
import { capture } from '@/lib/analytics'
import { captionDocx, captionFile, CAPTION_PROBLEMS, type CaptionResult } from '@/lib/captions'
import { isElectronNative } from '@/lib/electronNative'
import { nativeImportSupported } from '@/lib/nativeImport'
import { autoNotes, notesState } from '@/lib/makeNotes'
import { useFeature } from '@/lib/useFeature'
import { link, quiet } from '@/components/GroupUi'

const KINDS = /\.(vtt|srt|txt|docx)$/i
const MAX_FILES = 10
const MAX_BYTES = 15 * 1024 * 1024
// How much text is searched for words (process-text-upload, lib/nativeImport.ts).
const WORDS_FROM_CHARS = 105_000

type Status = 'waiting' | 'reading' | 'words' | 'notes' | 'done' | 'failed'
interface Item { key: string; name: string; status: Status; message?: string; sessionId?: string; terms?: number; notes?: boolean; long?: boolean; pct?: number }

const ERRORS: Record<string, string> = {
  rate_limited: 'You have reached this hour’s limit for imports. Add the rest in an hour.',
  unauthorized: 'Your sign-in ran out. Reload this page and try again.',
  'Not authenticated': 'Your sign-in ran out. Reload this page and try again.',
  text_too_large: 'This file is too long to add in one go.',
}
// Pointless to try the next file straight after one of these.
const STOPS = new Set(['rate_limited', 'unauthorized', 'Not authenticated'])

async function read(file: File): Promise<CaptionResult> {
  if (!/\.docx$/i.test(file.name)) return captionFile(new Uint8Array(await file.arrayBuffer()))
  const { default: JSZip } = await import('jszip')
  const xml = await (await JSZip.loadAsync(file)).files['word/document.xml']?.async('string')
  return xml ? captionDocx(xml) : { ok: false, problem: 'not_text' }
}

export function CaptionImport({ checkTrial, sendText }: {
  checkTrial: () => Promise<boolean>
  sendText: (text: string, fileName: string, source: string, onProgress?: (pct: number) => void) => Promise<{ session_id: string; term_count: number }>
}) {
  const lecturePage = useFeature('lecture_page')
  const [items, setItems] = useState<Item[]>([])
  const [busy, setBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [notice, setNotice] = useState('')
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const stop = useRef(false)
  const desktop = isElectronNative()
  // An older Windows app cannot read text itself, and must not send it away instead.
  const tooOld = desktop && !nativeImportSupported()

  const run = async (files: File[]) => {
    if (busy || !files.length) return
    const seen = new Set<string>()
    const good = files.filter(f => KINDS.test(f.name) && !seen.has(`${f.name}|${f.size}`) && seen.add(`${f.name}|${f.size}`))
    const batch = good.slice(0, MAX_FILES)
    const wrong = files.filter(f => !KINDS.test(f.name)).length
    setNotice([
      wrong ? `${wrong === 1 ? 'One file was' : `${wrong} files were`} left out. Captions end in .vtt, .srt, .txt or .docx.` : '',
      good.length > MAX_FILES ? `The first ${MAX_FILES} files are being added. Add the others afterwards.` : '',
    ].filter(Boolean).join(' '))
    if (!batch.length) { setItems([]); return }

    const list: Item[] = batch.map((f, i) => ({ key: `${i}|${f.name}`, name: f.name.replace(/\.[^.]+$/, ''), status: 'waiting' }))
    const set = (i: number, change: Partial<Item>) => { list[i] = { ...list[i], ...change }; setItems([...list]) }
    const rest = (from: number, message: string) => { for (let k = from; k < list.length; k++) if (list[k].status === 'waiting') set(k, { status: 'failed', message }) }
    setItems([...list]); setBusy(true); setStopping(false); stop.current = false
    capture('caption_import_started', { files: batch.length, on_device: desktop })
    const texts: string[] = []

    for (let i = 0; i < batch.length; i++) {
      if (stop.current) { rest(i, 'Not added. You stopped before this one.'); break }
      const kind = batch[i].name.split('.').pop()!.toLowerCase()
      set(i, { status: 'reading' })
      let got: CaptionResult
      try {
        got = batch[i].size > MAX_BYTES ? { ok: false, problem: 'not_text' } : await read(batch[i])
      } catch { got = { ok: false, problem: 'not_text' } }
      if (!got.ok) {
        set(i, { status: 'failed', message: CAPTION_PROBLEMS[got.problem] })
        capture('caption_import_failed', { kind, reason: got.problem })
        continue
      }
      // Asked before each file, because each one is a lecture of its own.
      if (!(await checkTrial())) { set(i, { status: 'waiting' }); rest(i, 'Not added.'); break }
      set(i, { status: 'words' })
      try {
        const r = await sendText(got.text, batch[i].name, 'transcript_upload', pct => set(i, { pct: Math.round(pct) }))
        texts[i] = got.text
        set(i, { status: 'done', sessionId: r.session_id, terms: r.term_count, long: got.text.length > WORDS_FROM_CHARS })
        capture('caption_import_completed', { kind, timed: got.timed, minutes: got.minutes, chars: got.text.length, terms_detected: r.term_count, on_device: desktop })
      } catch (e) {
        const code = e instanceof Error ? e.message : ''
        set(i, { status: 'failed', message: ERRORS[code] ?? 'This one could not be added. Check your connection and try it again.' })
        capture('caption_import_failed', { kind, reason: ERRORS[code] ? code : 'import_failed' })
        if (STOPS.has(code)) { rest(i + 1, ERRORS[code]); break }
      }
    }

    // Notes last, so every lecture is safely saved before the slow part. The
    // same rules as after a live lecture (free accounts have a few a month).
    for (let i = 0; i < list.length && !stop.current; i++) {
      const id = list[i].sessionId
      if (!id) continue
      set(i, { status: 'notes' })
      try { await autoNotes(id, texts[i]) } catch (e) { console.error('notes after caption import:', e) }
      set(i, { status: 'done', notes: notesState(id).status === 'done' })
    }
    setBusy(false); setStopping(false)
  }

  const done = items.filter(i => i.sessionId).length
  const say = (i: Item) =>
    i.status === 'waiting' ? 'Waiting its turn'
      : i.status === 'reading' ? 'Reading the file'
        : i.status === 'words' ? `Finding and explaining the difficult words${desktop ? ', on this computer' : ''}`
          : i.status === 'notes' ? 'Added. Writing notes'
            : i.status === 'failed' ? i.message
              : `Added. ${i.terms === 1 ? '1 word' : `${i.terms ?? 0} words`} explained${i.notes ? ', notes written' : ''}.${i.long ? ' It is a long lecture, so words come from about the first two hours. The whole transcript is there.' : ''}`

  return (
    <section className="mb-5 animate-step opacity-0" style={{ animationDelay: '120ms', animationFillMode: 'forwards' }} aria-labelledby="captions-title">
      <div className="rounded-2xl dark:bg-white/[0.03] bg-[#FFFFFF] border dark:border-white/[0.07] border-black/[0.16] px-5 py-5">
        <h2 id="captions-title" className="text-[15px] font-semibold dark:text-white text-gray-900">Captions from a recorded lecture</h2>
        <p className="text-[13px] leading-relaxed dark:text-white/65 text-gray-700 mt-1.5">
          Missed it, or no time to play it back? Download the captions or transcript from Panopto, Echo360, Zoom, Teams or YouTube and add them here. Each file becomes one lecture.
        </p>

        {tooOld ? (
          <p className="text-[14px] leading-relaxed dark:text-white/80 text-gray-800 mt-4">Update Demist from the Microsoft Store to add captions on this computer.</p>
        ) : (
          <div
            onDragOver={e => { e.preventDefault(); setOver(true) }}
            onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); setOver(false); void run([...e.dataTransfer.files]) }}
            className={`mt-4 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${over ? 'border-brand-500/60 bg-brand-500/[0.07]' : 'dark:border-white/[0.1] border-black/[0.13]'}`}
          >
            <input
              ref={picker} type="file" multiple accept=".vtt,.srt,.txt,.docx" className="hidden" aria-label="Caption files"
              onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void run(f) }}
            />
            <button onClick={() => picker.current?.click()} disabled={busy} className={quiet}>{busy ? 'Adding your lectures…' : items.length ? 'Choose more files' : 'Choose caption files'}</button>
            <p className="text-[12px] dark:text-white/60 text-gray-600 mt-2.5">.vtt, .srt, .txt or .docx, up to {MAX_FILES} at once. You can also drop them here.</p>
          </div>
        )}

        <div aria-live="polite">
          {notice && <p className="text-[13px] leading-relaxed dark:text-white/75 text-gray-700 mt-3">{notice}</p>}
          {items.length > 1 && <p className="text-[13px] font-medium dark:text-white/80 text-gray-800 mt-4">{done} of {items.length} added{busy ? ' so far' : ''}</p>}
          {items.length > 0 && (
            <ul className="mt-2 divide-y dark:divide-white/[0.06] divide-black/[0.07]">
              {items.map(i => (
                <li key={i.key} className="py-3 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium dark:text-white text-gray-900 break-words">{i.name}</p>
                    <p className={`text-[13px] leading-relaxed mt-0.5 ${i.status === 'failed' ? 'dark:text-amber-200 text-amber-900' : 'dark:text-white/65 text-gray-700'}`}>{say(i)}{i.status === 'words' && i.pct !== undefined && <span aria-hidden className="tabular-nums"> · {i.pct}%</span>}</p>
                  </div>
                  {i.sessionId && (
                    <Link href={lecturePage ? `/history/${i.sessionId}` : `/history?session=${i.sessionId}`} className={`${link} shrink-0 min-h-10 flex items-center`} aria-label={`Open ${i.name}`}>Open</Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        {busy && items.length > 1 && (
          <button onClick={() => { stop.current = true; setStopping(true) }} disabled={stopping} className={`${quiet} mt-2`}>{stopping ? 'Stopping after this one…' : 'Stop after this one'}</button>
        )}
        <p className="text-[12px] leading-relaxed dark:text-white/60 text-gray-600 mt-4">
          The names of who is speaking are taken out where Demist can spot them. Captions are usually made automatically, so check anything important.
        </p>
      </div>
    </section>
  )
}
