'use client'

// Saving a lecture's notes on the student's own device. Nothing is sent
// anywhere: the Word file is built here, and the PDF is the device's own
// "Save as PDF" in its print window.
import { createClient } from '@/lib/supabase'
import { docx, fileName, longDate, madeLine, REMINDERS_HEADING, WORDS_HEADING, type NotesFile } from '@/lib/notesFile'

/** The date and words that go with the notes. Throws, so a file is never quietly missing them. */
export async function withDateAndWords(sessionId: string, f: Omit<NotesFile, 'heldAt' | 'words'>): Promise<NotesFile> {
  const sb = createClient()
  const [s, t] = await Promise.all([
    sb.from('sessions').select('started_at').eq('id', sessionId).maybeSingle(),
    sb.from('terms').select('term, definition').eq('session_id', sessionId).order('created_at'),
  ])
  if (s.error || t.error) throw new Error('read failed')
  return { ...f, heldAt: (s.data?.started_at as string | undefined) ?? null, words: (t.data ?? []) as NotesFile['words'] }
}

export async function saveAsWord(f: NotesFile): Promise<void> {
  const blob = new Blob([await docx(f)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName(f.title, f.heldAt, 'docx')
  a.click()
  // Safari still needs the address for a moment after the click.
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

const PRINT_CSS = `
@media screen { .demist-print { display: none } }
@media print {
  @page { margin: 18mm }
  html, body { background: #fff !important; color: #000 !important; color-scheme: light !important; min-height: 0 !important; height: auto !important; overflow: visible !important }
  html::after { display: none !important }
  body > *:not(.demist-print) { display: none !important }
  .demist-print { font-size: 12pt; line-height: 1.5; color: #000 }
  .demist-print h1 { font-size: 20pt; font-weight: 700; line-height: 1.2; margin: 0 0 2pt }
  .demist-print h2 { font-size: 14pt; font-weight: 700; margin: 16pt 0 4pt; break-after: avoid }
  .demist-print ul { list-style: disc; margin: 0; padding-inline-start: 16pt }
  .demist-print li, .demist-print p { margin: 0 0 4pt; break-inside: avoid; overflow-wrap: anywhere }
  .demist-print .quiet { font-size: 10pt; color: #444 }
}`

// A page of its own placed beside the app, which alone is printed. Text goes
// in as text, never as HTML.
export function printNotes(f: NotesFile): void {
  document.querySelectorAll('.demist-print').forEach(n => n.remove())
  const page = document.createElement('div')
  page.className = 'demist-print'
  const add = (to: HTMLElement, tag: string, text: string, cls = '') => {
    const n = document.createElement(tag)
    n.dir = 'auto'; n.textContent = text; if (cls) n.className = cls
    to.appendChild(n)
    return n
  }
  const list = (items: string[]) => { const ul = add(page, 'ul', ''); items.forEach(i => add(ul, 'li', i)) }
  const css = document.createElement('style')
  css.textContent = PRINT_CSS
  page.appendChild(css)
  add(page, 'h1', f.title)
  if (f.heldAt) add(page, 'p', longDate(f.heldAt), 'quiet')
  for (const s of f.sections) { if (s.heading) add(page, 'h2', s.heading); if (s.points.length) list(s.points) }
  if (f.reminders.length) { add(page, 'h2', REMINDERS_HEADING); list(f.reminders) }
  if (f.words.length) {
    add(page, 'h2', WORDS_HEADING)
    for (const w of f.words) { const p = add(page, 'p', ''); add(p, 'strong', w.term); p.append(`: ${w.definition}`) }
  }
  add(page, 'p', madeLine(f.edited), 'quiet')
  document.body.appendChild(page)

  // The print window offers the page's title as the file name.
  const title = document.title
  document.title = fileName(f.title, f.heldAt, 'pdf').replace(/\.pdf$/, '')
  let done = false
  const tidyUp = () => { if (done) return; done = true; page.remove(); document.title = title }
  // Left a moment: phones say printing has finished before they have drawn it.
  window.addEventListener('afterprint', () => setTimeout(tidyUp, 1000), { once: true })
  setTimeout(tidyUp, 120_000)
  window.print()
}
