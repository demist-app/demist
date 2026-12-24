'use client'

// Editing a lecture's notes in place: every heading and point is a box you
// type in. Saving is lib/noteEdits.ts; this only holds what is on screen.
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { NotesSection } from '@/lib/lectureNotes'

interface Row { id: string; text: string }
interface Part { id: string; heading: string; rows: Row[] }
type Removed = { part: string; at: number; row: Row } | { part: null; at: number; gone: Part }

let made = 0
const newId = () => `note-line-${++made}`
const box = 'block w-full min-w-0 resize-none overflow-hidden rounded-lg border dark:border-white/[0.12] border-black/[0.14] dark:bg-white/[0.04] bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500/50 placeholder:text-gray-500'
const small = 'min-h-10 px-2 text-[13px] font-medium text-brand-700 dark:text-brand-300 hover:opacity-80 transition-opacity'

// A box as tall as its text, so nothing is ever hidden inside it.
function Line({ id, value, label, className, onText, onKeyDown, placeholder }: {
  id: string; value: string; label: string; className: string; placeholder?: string
  onText: (v: string) => void; onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const fit = () => { const t = ref.current; if (t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px` } }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [value])
  return <textarea ref={ref} id={id} rows={1} dir="auto" value={value} aria-label={label} placeholder={placeholder} onChange={e => onText(e.target.value)} onKeyDown={onKeyDown} className={`${box} ${className}`} />
}

export function NotesEditor({ start, onChange }: { start: NotesSection[]; onChange: (s: NotesSection[]) => void }) {
  const [parts, setParts] = useState<Part[]>(() => start.map(s => ({ id: newId(), heading: s.heading, rows: s.points.map(text => ({ id: newId(), text })) })))
  const [removed, setRemoved] = useState<Removed | null>(null)
  const focus = useRef<string | null>(null)
  useEffect(() => {
    if (!focus.current) return
    const el = document.getElementById(focus.current)
    focus.current = null
    el?.focus()
    if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length)
  })

  const put = (next: Part[]) => { setParts(next); onChange(next.map(p => ({ heading: p.heading, points: p.rows.map(r => r.text) }))) }
  const inPart = (id: string, fn: (p: Part) => Part) => put(parts.map(p => (p.id === id ? fn(p) : p)))

  const addLine = (part: string, at: number) => {
    const row = { id: newId(), text: '' }
    focus.current = row.id
    inPart(part, p => ({ ...p, rows: [...p.rows.slice(0, at), row, ...p.rows.slice(at)] }))
  }
  // Pasting several lines makes several points.
  const typed = (part: string, at: number, value: string) => {
    const [first, ...rest] = value.split(/\r?\n/)
    const more = rest.filter(t => t.trim()).map(text => ({ id: newId(), text: text.replace(/^\s*[-•*]\s+/, '') }))
    if (more.length) focus.current = more[more.length - 1].id
    inPart(part, p => ({ ...p, rows: [...p.rows.slice(0, at), { ...p.rows[at], text: first }, ...more, ...p.rows.slice(at + 1)] }))
  }
  const removeRow = (part: Part, at: number) => {
    setRemoved({ part: part.id, at, row: part.rows[at] })
    focus.current = 'note-undo'
    inPart(part.id, p => ({ ...p, rows: p.rows.filter((_, i) => i !== at) }))
  }
  const removePart = (at: number) => {
    setRemoved({ part: null, at, gone: parts[at] })
    focus.current = 'note-undo'
    put(parts.filter((_, i) => i !== at))
  }
  const undo = () => {
    const r = removed
    if (!r) return
    setRemoved(null)
    if (r.part === null) { focus.current = r.gone.id; put([...parts.slice(0, r.at), r.gone, ...parts.slice(r.at)]); return }
    focus.current = r.row.id
    inPart(r.part, p => ({ ...p, rows: [...p.rows.slice(0, r.at), r.row, ...p.rows.slice(r.at)] }))
  }

  // Undo appears where the line was, so the eye does not have to hunt.
  const undoBar = (what: string) => (
    <div className="flex items-center gap-2 text-[13px] dark:text-white/70 text-gray-700">
      <span role="status">{what} deleted.</span>
      <button type="button" id="note-undo" onClick={undo} className={`${small} underline underline-offset-2`}>Undo</button>
    </div>
  )
  const undoAt = (part: string, at: number, of: number) => removed?.part === part && Math.min(removed.at, of) === at ? <li className="list-none">{undoBar('Line')}</li> : null
  const undoPart = (at: number) => removed?.part === null && Math.min(removed.at, parts.length) === at ? undoBar('Section') : null

  return (
    <div className="space-y-5">
      {parts.map((p, i) => (
        <div key={p.id}>
          {undoPart(i)}
          <Line
            id={p.id} value={p.heading} label={`Heading of section ${i + 1}`} placeholder="Heading"
            className="text-[calc(0.9375rem*var(--df-scale))] font-semibold dark:text-white/90 text-gray-900"
            onText={v => inPart(p.id, x => ({ ...x, heading: v.replace(/\s*\r?\n\s*/g, ' ') }))}
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (p.rows[0]?.text === '') document.getElementById(p.rows[0].id)?.focus(); else addLine(p.id, 0)
            } }}
          />
          <ul className="mt-2 space-y-2">
            {p.rows.map((r, j) => (
              <Fragment key={r.id}>
                {undoAt(p.id, j, p.rows.length)}
                <li className="flex items-start gap-1">
                  <Line
                    id={r.id} value={r.text} label={`Section ${i + 1}, line ${j + 1}`} placeholder="Your line"
                    className="text-[calc(0.875rem*var(--df-scale))] leading-relaxed dark:text-white/85 text-gray-800"
                    onText={v => typed(p.id, j, v)}
                    onKeyDown={e => {
                      if (e.nativeEvent.isComposing) return
                      if (e.key === 'Enter') { e.preventDefault(); addLine(p.id, j + 1) }
                      if (e.key === 'Backspace' && !r.text) {
                        e.preventDefault()
                        focus.current = j > 0 ? p.rows[j - 1].id : p.id
                        inPart(p.id, x => ({ ...x, rows: x.rows.filter(y => y.id !== r.id) }))
                      }
                    }}
                  />
                  <button type="button" onClick={() => removeRow(p, j)} aria-label={`Delete line ${j + 1} of section ${i + 1}`} title="Delete this line" className="shrink-0 h-10 w-10 grid place-items-center rounded-lg dark:text-white/60 text-gray-600 dark:hover:bg-white/[0.06] hover:bg-black/[0.05] transition-colors">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                </li>
              </Fragment>
            ))}
            {undoAt(p.id, p.rows.length, p.rows.length)}
          </ul>
          <div className="flex flex-wrap gap-x-3">
            <button type="button" onClick={() => addLine(p.id, p.rows.length)} className={small} aria-label={`Add a line to section ${i + 1}`}>+ Add a line</button>
            {p.rows.length === 0 && <button type="button" onClick={() => removePart(i)} className={small}>Delete this section</button>}
          </div>
        </div>
      ))}
      {undoPart(parts.length)}
      <button type="button" onClick={() => { const id = newId(); focus.current = id; put([...parts, { id, heading: '', rows: [{ id: newId(), text: '' }] }]) }} className={`${small} border-t dark:border-white/[0.08] border-black/[0.08] w-full text-left pt-1`}>+ Add a section</button>
    </div>
  )
}
