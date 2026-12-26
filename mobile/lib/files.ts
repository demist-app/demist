// Files in and out: choosing one, and handing one to the share sheet (which
// is where "Save to Files", Mail, Pages and Print live).
import * as DocumentPicker from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { supabase } from './supabase'
import { docx, fileName, longDate, madeLine, REMINDERS_HEADING, rightToLeft, WORDS_HEADING, type NotesFile } from './shared/notesFile'
import { lectureLabels, type ExamSheet, type SheetLine } from './shared/studyToolRules'

export interface Picked { name: string; size: number; bytes: () => Promise<Uint8Array> }

/** Any kind of file: iOS does not know .vtt or .srt, so a filter would grey them out. */
export async function pickFiles(multiple = false): Promise<Picked[]> {
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple, copyToCacheDirectory: true })
  if (r.canceled) return []
  return r.assets.map(a => ({
    name: a.name, size: a.size ?? 0,
    // a.file only exists in the web preview.
    bytes: async () => (a.file ? new Uint8Array(await a.file.arrayBuffer()) : await new File(a.uri).bytes()),
  }))
}

// % and # mean something in a file's address.
const place = (name: string) => {
  const f = new File(Paths.cache, name.replace(/[%#]/g, ' ').replace(/\s+/g, ' '))
  if (f.exists) f.delete()
  return f
}

async function sharePdf(html: string, name: string): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842, margins: { top: 50, bottom: 50, left: 50, right: 50 } })
  const to = place(name)
  await new File(uri).move(to)
  await Sharing.shareAsync(to.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' })
}

/** The date and words that go with the notes. Throws, so a file is never quietly missing them. */
export async function withDateAndWords(sessionId: string, f: Omit<NotesFile, 'heldAt' | 'words'>): Promise<NotesFile> {
  const [s, t] = await Promise.all([
    supabase.from('sessions').select('started_at').eq('id', sessionId).maybeSingle(),
    supabase.from('terms').select('term, definition').eq('session_id', sessionId).order('created_at'),
  ])
  if (s.error || t.error) throw new Error('read failed')
  return { ...f, heldAt: (s.data?.started_at as string | undefined) ?? null, words: (t.data ?? []) as NotesFile['words'] }
}

export async function shareAsWord(f: NotesFile): Promise<void> {
  const to = place(fileName(f.title, f.heldAt, 'docx'))
  to.create()
  to.write(await docx(f))
  await Sharing.shareAsync(to.uri, { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', UTI: 'org.openxmlformats.wordprocessingml.document' })
}

// Always escaped: a lecture's words are text, never part of the page.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const el = (tag: string, text: string, cls = '') => `<${tag} dir="${rightToLeft(text) ? 'rtl' : 'ltr'}"${cls ? ` class="${cls}"` : ''}>${esc(text)}</${tag}>`
const list = (items: string[]) => (items.length ? `<ul>${items.map(i => el('li', i)).join('')}</ul>` : '')
const pair = (term: string, text: string) => `<p><strong>${esc(term)}</strong>: ${esc(text)}</p>`
const page = (body: string) => `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><style>
body { font: 12pt/1.5 -apple-system, sans-serif; color: #000; margin: 0 }
h1 { font-size: 20pt; line-height: 1.2; margin: 0 0 4pt }
h2 { font-size: 14pt; margin: 16pt 0 4pt; break-after: avoid }
ul { margin: 0; padding-inline-start: 16pt }
li, p { margin: 0 0 4pt; break-inside: avoid; overflow-wrap: anywhere }
.quiet { font-size: 10pt; color: #444 }
</style></head><body>${body}</body></html>`

export function notesHtml(f: NotesFile): string {
  return page([
    el('h1', f.title), f.heldAt ? el('p', longDate(f.heldAt), 'quiet') : '',
    ...f.sections.map(s => (s.heading ? el('h2', s.heading) : '') + list(s.points)),
    f.reminders.length ? el('h2', REMINDERS_HEADING) + list(f.reminders) : '',
    f.words.length ? el('h2', WORDS_HEADING) + f.words.map(w => pair(w.term, w.definition)).join('') : '',
    el('p', madeLine(f.edited), 'quiet'),
  ].join(''))
}
export const shareAsPdf = (f: NotesFile) => sharePdf(notesHtml(f), fileName(f.title, f.heldAt, 'pdf'))

export function sheetHtml(sheet: ExamSheet): string {
  const names = lectureLabels(sheet)
  const row = (l: SheetLine) => `${l.text} (${l.from.map(i => names[i]).join('; ')})`
  const part = (title: string, lines: SheetLine[]) => (lines.length ? el('h2', title) + list(lines.map(row)) : '')
  return page([
    el('h1', `${sheet.module}: exam sheet`),
    part('What the lecturer said about the exam, in their own words', sheet.exam),
    ...sheet.topics.map(t => part(t.title, t.lines)),
    sheet.definitions.length ? el('h2', 'Definitions') + sheet.definitions.map(d => pair(d.term, row(d))).join('') : '',
    part('Dates, names and figures', sheet.facts),
    el('p', 'Made automatically from your notes. It may miss things, so check it against your lectures.', 'quiet'),
  ].join(''))
}
export const shareSheetPdf = (sheet: ExamSheet) => sharePdf(sheetHtml(sheet), fileName(`${sheet.module} exam sheet`, null, 'pdf'))
