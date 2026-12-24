'use client'

// One module on a few pages: key ideas, definitions, dates and names, and what
// the lecturer said about the exam. Made from the student's own notes, and every
// line names the lecture it came from.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { useEntitlements } from '@/lib/entitlements'
import { readAll } from '@/lib/readAll'
import { lectureLabels, markTold, moduleKey, sheetAsText, studyTool, visibleSheet, type ExamSheet as Sheet, type SheetLine, type Trouble } from '@/lib/studyTools'
import { useStudyTool } from '@/lib/useStudyTool'
import { PaywallModal } from '@/components/PaywallModal'
import { card, link, primary, quiet } from '@/components/GroupUi'
import { body, Making, small, TroubleNote, useTold } from '@/components/lecture/StudyBits'

const DAY_MS = 86_400_000
interface Row { id: string; subject: string | null; started_at: string }

export function ExamSheet({ module }: { module: string }): React.ReactNode {
  const on = useStudyTool('exam_sheet')
  const { limits, loaded } = useEntitlements()
  const [saved, setSaved] = useState<Sheet | null>(null)
  const [withNotes, setWithNotes] = useState<string[]>([])    // lectures in this module that are open and have notes
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [paywall, setPaywall] = useState(false)
  const [told, setTold] = useTold()
  const paper = useRef<HTMLDivElement>(null)
  const key = moduleKey(module).slice(0, 400), days = limits.historyDays

  const load = useCallback(async () => {
    const sb = createClient()
    const [item, rows] = await Promise.all([
      sb.from('study_items').select('body').eq('kind', 'exam_sheet').eq('ref', key).is('session_id', null).maybeSingle(),
      readAll<Row>((a, b) => sb.from('sessions').select('id, subject, started_at').not('summary', 'is', null).not('subject', 'is', null).order('started_at').order('id').range(a, b)),
    ])
    if (item.error || !rows) { setPhase('failed'); return }
    setSaved((item.data?.body as Sheet | undefined) ?? null)
    setWithNotes(rows.filter(r => moduleKey(r.subject).slice(0, 400) === key && (days === null || Date.parse(r.started_at) >= Date.now() - days * DAY_MS)).map(r => r.id))
    setPhase('ready')
  }, [key, days])
  useEffect(() => { if (on && loaded && key) void load() }, [on, loaded, key, load])

  if (!on || !key || phase === 'loading') return null
  const make = async () => {
    if (busy) return
    setBusy(true); setTrouble(null); setMsg(''); markTold(); setTold()
    const r = await studyTool<{ sheet: Sheet; already?: boolean }>('exam_sheet', { module })
    setBusy(false)
    if (!r.ok) { setTrouble(r.trouble.reason === 'no_notes' ? { ...r.trouble, text: 'This needs notes from at least one lecture in this module. Make some first, then come back.' } : r.trouble); return }
    capture('exam_sheet_made', { lectures: r.sheet.lectures.length, update: !!saved })
    setSaved(r.sheet); setMsg(r.already ? 'Your sheet is already up to date.' : 'Your exam sheet is ready.')
  }

  const seen = saved && visibleSheet(saved, days)
  const sheet = seen?.sheet, names = sheet ? lectureLabels(sheet) : []
  const known = new Set(saved?.lectures.map(l => l.id))
  // A very long module leaves its oldest lectures out on purpose.
  const added = saved && !saved.more ? withNotes.filter(id => !known.has(id)).length : 0
  const from = (l: { from: number[] }) => <span className="ms-1.5 text-[12px] dark:text-white/55 text-gray-600">({l.from.slice(0, 3).map(i => names[i]).join('; ')}{l.from.length > 3 ? ` and ${l.from.length - 3} more` : ''})</span>
  const lines = (list: SheetLine[]) => <ul className="space-y-1.5 list-disc ps-5 marker:text-brand-500/60">{list.map((l, i) => <li key={i} dir="auto" className={body}>{l.text}{from(l)}</li>)}</ul>
  const h = 'text-[16px] font-semibold mb-1.5'

  return (
    <section aria-labelledby="exam-sheet" className="mt-8">
      <h2 id="exam-sheet" className="text-[18px] font-bold mb-1.5">Exam sheet</h2>
      {phase === 'failed' ? <TroubleNote trouble={{ reason: 'read', text: 'Your exam sheet could not be loaded.', pro: false }} source="study_exam_sheet" retry={() => { setPhase('loading'); void load() }} /> : (
        <>
          <div className="print:hidden">
            {!sheet && <p className="text-[15px] leading-relaxed dark:text-white/75 text-gray-700 mb-3">
              {withNotes.length ? `Your notes from ${withNotes.length === 1 ? 'one lecture' : `${withNotes.length} lectures`} on a few pages: key ideas, definitions, dates and names.` : 'Once a lecture in this module has notes, you can put the whole module on a few pages here.'}
              {withNotes.length && !told ? ' Your notes are sent to our server to make it.' : ''}
            </p>}
            {added > 0 && <p className="text-[15px] leading-relaxed mb-3">{added === 1 ? 'One lecture has' : `${added} lectures have`} notes that are not on this sheet yet.</p>}
            <div className="flex flex-wrap items-center gap-3">
              {!sheet && withNotes.length > 0 && <button type="button" onClick={() => void make()} disabled={busy} className={primary}>{busy ? 'Making it…' : 'Make an exam sheet'}</button>}
              {sheet && added > 0 && <button type="button" onClick={() => void make()} disabled={busy} className={primary}>{busy ? 'Updating…' : 'Update'}</button>}
              {sheet && <button type="button" onClick={() => { capture('exam_sheet_printed', {}); if (paper.current) printOnly(paper.current) }} className={quiet}>Print or save as PDF</button>}
              {sheet && <button type="button" className={`${link} min-h-10`} onClick={async () => { try { await navigator.clipboard.writeText(sheetAsText(sheet)); setMsg('Copied.') } catch { setMsg('Copying is blocked here. You can print instead.') } }}>Copy</button>}
            </div>
            <Making text={busy ? 'Reading your notes from the whole module. This can take up to a minute.' : msg} />
            <TroubleNote trouble={trouble} source="study_exam_sheet" retry={trouble?.reason === 'no_notes' ? undefined : () => void make()} />
          </div>
          {sheet && seen && (
            <>
              {seen.hidden > 0 && (
                <p className={`${small} mt-3 print:hidden`}>
                  This sheet also covers {seen.hidden} older lecture{seen.hidden === 1 ? '' : 's'}. Free opens the last {days} days, so those lines are not shown. Nothing has been deleted.{' '}
                  <button type="button" onClick={() => setPaywall(true)} className={`${link} min-h-10`}>See Pro</button>
                </p>
              )}
              <div ref={paper} className={`${card} px-5 sm:px-7 py-6 mt-4 space-y-6`}>
                <h3 className="text-[20px] font-bold leading-tight">{sheet.module}</h3>
                {sheet.exam.length > 0 && <section><h4 className={h}>What the lecturer said about the exam, in their own words</h4>{lines(sheet.exam)}</section>}
                {sheet.topics.map((t, i) => <section key={i}><h4 dir="auto" className={h}>{t.title}</h4>{lines(t.lines)}</section>)}
                {sheet.definitions.length > 0 && (
                  <section>
                    <h4 className={h}>Definitions</h4>
                    <dl className="space-y-2">{sheet.definitions.map((d, i) => <div key={i} dir="auto" className={body}><dt className="font-semibold inline">{d.term}: </dt><dd className="inline">{d.text}{from(d)}</dd></div>)}</dl>
                  </section>
                )}
                {sheet.facts.length > 0 && <section><h4 className={h}>Dates, names and figures</h4>{lines(sheet.facts)}</section>}
                <p className={small}>
                  Made automatically from your notes. It leaves things out and can be wrong, so check it against your lectures.
                  {sheet.more ? ` It covers your latest ${sheet.lectures.length} lectures with notes; ${sheet.more} older ones are not on it.` : ''}
                </p>
              </div>
            </>
          )}
          {paywall && <PaywallModal source="study_exam_sheet_locked" onClose={() => setPaywall(false)} />}
        </>
      )}
    </section>
  )
}

// Prints this and nothing else, wherever on a page it has been put. A copy goes
// straight into <body>, so the page's own layout cannot cut it into pieces.
function printOnly(el: HTMLElement) {
  document.getElementById('exam-sheet-print')?.remove()
  const root = document.createElement('div')
  root.id = 'exam-sheet-print'
  const style = document.createElement('style')
  style.textContent = `#exam-sheet-print { display: none }
@media print {
  body > *:not(#exam-sheet-print) { display: none !important }
  #exam-sheet-print { display: block }
  #exam-sheet-print * { color: #000 !important; background: none !important; border-color: transparent !important }
  #exam-sheet-print li, #exam-sheet-print dl > div { break-inside: avoid }
  #exam-sheet-print h3, #exam-sheet-print h4 { break-after: avoid }
}`
  root.append(style, el.cloneNode(true))
  document.body.append(root)
  // Phones fire afterprint before they have drawn the page.
  window.addEventListener('afterprint', () => setTimeout(() => root.remove(), 1500), { once: true })
  window.print()
}
