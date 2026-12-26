// One module on a few pages, from the student's own notes. Every line names
// the lecture it came from. As web/components/lecture/ExamSheet.tsx, with the
// choice of module in front.
import { useCallback, useEffect, useState } from 'react'
import { Share, View } from 'react-native'
import { supabase as sb } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { capture } from '../lib/analytics'
import { shareSheetPdf } from '../lib/files'
import { seePro, studyTool } from '../lib/studyTools'
import { readAll } from '../lib/shared/readAll'
import { lectureLabels, moduleKey, sheetAsText, visibleSheet, type ExamSheet as Sheet, type SheetLine, type Trouble } from '../lib/shared/studyToolRules'
import { Button, Card, ListGroup, ListRow, ModalBar, Screen, T, Title } from '../components/ui'
import { Link, Making, Problem, TroubleNote, Waiting } from '../components/bits'

interface Row { id: string; subject: string; started_at: string }
interface Module { key: string; name: string; open: string[] }   // open: lectures with notes that this plan can open
const keyOf = (s: string) => moduleKey(s).slice(0, 400)

export default function Exam() {
  const { limits, profileLoaded } = useAccount()
  const days = limits.historyDays
  const [modules, setModules] = useState<Module[] | null>(null)
  const [sheets, setSheets] = useState<Map<string, Sheet>>(new Map())
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)

  const load = useCallback(async () => {
    setFailed(false)
    const [rows, items] = await Promise.all([
      readAll<Row>((a, b) => sb.from('sessions').select('id, subject, started_at').not('summary', 'is', null).not('subject', 'is', null).order('started_at').order('id').range(a, b)),
      readAll<{ ref: string; body: Sheet }>((a, b) => sb.from('study_items').select('ref, body').eq('kind', 'exam_sheet').is('session_id', null).order('id').range(a, b), 100),
    ])
    if (!rows || !items) { setFailed(true); return }
    const by = new Map<string, Module>()
    for (const i of items) by.set(i.ref, { key: i.ref, name: i.body.module, open: [] })
    for (const r of rows) {
      const key = keyOf(r.subject)
      if (!key) continue
      const m = by.get(key) ?? { key, name: r.subject.trim(), open: [] }
      if (days === null || Date.parse(r.started_at) >= Date.now() - days * 86_400_000) m.open.push(r.id)
      by.set(key, m)
    }
    setSheets(new Map(items.map(i => [i.ref, i.body])))
    setModules([...by.values()].filter(m => m.open.length || items.some(i => i.ref === m.key)).sort((a, b) => a.name.localeCompare(b.name)))
  }, [days])
  useEffect(() => { if (profileLoaded) void load() }, [profileLoaded, load])

  const one = modules?.find(m => m.key === picked)
  return (
    <Screen>
      <ModalBar label="Done" />
      <Title sub={one ? undefined : 'Your notes from a whole module on a few pages: key ideas, definitions, dates and names.'}>{one ? one.name : 'Exam sheets'}</Title>
      {failed ? <Problem text="Your exam sheets could not be loaded." retry={() => void load()} /> : !modules ? <Waiting />
        : one ? (
          <>
            {modules.length > 1 ? <Link label="All modules" onPress={() => setPicked(null)} /> : null}
            <OneModule key={one.key} m={one} saved={sheets.get(one.key) ?? null} days={days} onMade={s => setSheets(prev => new Map(prev).set(one.key, s))} />
          </>
        ) : modules.length ? (
          <ListGroup>
            {modules.map(m => <ListRow key={m.key} title={m.name} sub={`${m.open.length} ${m.open.length === 1 ? 'lecture' : 'lectures'} with notes`} detail={sheets.has(m.key) ? 'Ready' : undefined} onPress={() => setPicked(m.key)} />)}
          </ListGroup>
        ) : <T tone="muted">Once a lecture has a module and notes, you can put the whole module on a few pages here.</T>}
    </Screen>
  )
}

function OneModule({ m, saved, days, onMade }: { m: Module; saved: Sheet | null; days: number | null; onMade: (s: Sheet) => void }) {
  const [busy, setBusy] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [msg, setMsg] = useState('')
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const make = async () => {
    if (busy) return
    setBusy(true); setTrouble(null); setMsg('')
    const r = await studyTool<{ sheet: Sheet; already?: boolean }>('exam_sheet', { module: m.name })
    setBusy(false)
    if (!r.ok) { setTrouble(r.trouble.reason === 'no_notes' ? { ...r.trouble, text: 'This needs notes from at least one lecture in this module. Make some first, then come back.' } : r.trouble); return }
    capture('exam_sheet_made', { lectures: r.sheet.lectures.length, update: !!saved, platform: 'ios' })
    onMade(r.sheet); setMsg(r.already ? 'Your sheet is already up to date.' : 'Your exam sheet is ready.')
  }
  const seen = saved && visibleSheet(saved, days)
  const sheet = seen?.sheet, names = sheet ? lectureLabels(sheet) : []
  const known = new Set(saved?.lectures.map(l => l.id))
  // A very long module leaves its oldest lectures out on purpose.
  const added = saved && !saved.more ? m.open.filter(id => !known.has(id)).length : 0
  const pdf = async () => {
    if (!sheet || sharing) return
    setSharing(true); setMsg('')
    try { await shareSheetPdf(sheet); capture('exam_sheet_printed', { platform: 'ios' }) }
    catch (e) { console.error('[demist] exam sheet file:', e); setMsg('The file could not be made. Try again.') }
    setSharing(false)
  }
  const from = (l: SheetLine) => `  (${l.from.slice(0, 3).map(i => names[i]).join('; ')}${l.from.length > 3 ? ` and ${l.from.length - 3} more` : ''})`
  const line = (l: SheetLine, i: number, term?: string) => (
    <View key={i} style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
      {term ? null : <T tone="accent">•</T>}
      <T style={{ flex: 1 }}>{term ? <T weight={600}>{term}: </T> : null}{l.text}<T size={12} tone="muted">{from(l)}</T></T>
    </View>
  )
  const part = (title: string, key: string, lines: React.ReactNode[]) => (lines.length ? <View key={key} style={{ marginTop: 18 }}><T size={17} weight={700} accessibilityRole="header">{title}</T>{lines}</View> : null)

  return (
    <View style={{ gap: 12 }}>
      {!sheet ? <T tone="muted">Your notes from {m.open.length === 1 ? 'one lecture' : `${m.open.length} lectures`} on a few pages: key ideas, definitions, dates and names.</T> : null}
      {added > 0 ? <T>{added === 1 ? 'One lecture has' : `${added} lectures have`} notes that are not on this sheet yet.</T> : null}
      {!sheet && m.open.length ? <Button label={busy ? 'Making it' : 'Make an exam sheet'} disabled={busy} onPress={() => void make()} /> : null}
      {sheet && added > 0 ? <Button label={busy ? 'Updating' : 'Update'} disabled={busy} onPress={() => void make()} /> : null}
      {sheet ? <Button kind="secondary" label="Save or print as PDF" loading={sharing} onPress={() => void pdf()} /> : null}
      {sheet ? <Link label="Share as text" onPress={() => { Share.share({ message: sheetAsText(sheet) }).catch(() => {}) }} /> : null}
      <Making busy={busy} text={busy ? 'Reading your notes from the whole module. This can take up to a minute.' : msg} />
      <TroubleNote trouble={trouble} source="study_exam_sheet" retry={trouble?.reason === 'no_notes' ? undefined : () => void make()} />
      {seen && seen.hidden > 0 ? (
        <View>
          <T size={14} tone="muted">This sheet also covers {seen.hidden} older lecture{seen.hidden === 1 ? '' : 's'}. Free opens the last {days} days, so those lines are not shown. Nothing has been deleted.</T>
          <Link label="See Pro" onPress={() => seePro('study_exam_sheet_locked')} />
        </View>
      ) : null}
      {sheet ? (
        <Card style={{ paddingTop: 2 }}>
          {part('What the lecturer said about the exam, in their own words', 'exam', sheet.exam.map((l, i) => line(l, i)))}
          {sheet.topics.map((t, i) => part(t.title, `t${i}`, t.lines.map((l, j) => line(l, j))))}
          {part('Definitions', 'defs', sheet.definitions.map((d, i) => line(d, i, d.term)))}
          {part('Dates, names and figures', 'facts', sheet.facts.map((l, i) => line(l, i)))}
          <T size={13} tone="muted" style={{ marginTop: 18 }}>
            Made automatically from your notes. It leaves things out and can be wrong, so check it against your lectures.
            {sheet.more ? ` It covers your latest ${sheet.lectures.length} lectures with notes; ${sheet.more} older ones are not on it.` : ''}
          </T>
        </Card>
      ) : null}
    </View>
  )
}
