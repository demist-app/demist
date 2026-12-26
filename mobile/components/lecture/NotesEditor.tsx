// Editing a lecture's notes in place, as web/components/lecture/NotesEditor.tsx:
// every heading and point is a box you type in. Saving is lib/shared/noteEdits.ts.
import { Fragment, useEffect, useRef, useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { usePrefs } from '../../lib/prefs'
import type { NotesSection } from '../../lib/shared/lectureNotes'
import { Input, T } from '../ui'
import { Link, useBox } from '../bits'
import { CloseIcon } from '../icons'

interface Row { id: string; text: string }
interface Part { id: string; heading: string; rows: Row[] }
type Removed = { part: string; at: number; row: Row } | { part: null; at: number; gone: Part }
let made = 0
const newId = () => `line-${++made}`

export function NotesEditor({ start, onChange }: { start: NotesSection[]; onChange: (s: NotesSection[]) => void }) {
  const { c, font, size } = usePrefs()
  const box = useBox()
  const [parts, setParts] = useState<Part[]>(() => start.map(s => ({ id: newId(), heading: s.heading, rows: s.points.map(text => ({ id: newId(), text })) })))
  const [removed, setRemoved] = useState<Removed | null>(null)
  const inputs = useRef(new Map<string, TextInput>())
  const focus = useRef<string | null>(null)
  useEffect(() => { if (focus.current) { inputs.current.get(focus.current)?.focus(); focus.current = null } })
  const hold = (id: string) => (r: TextInput | null) => { if (r) inputs.current.set(id, r); else inputs.current.delete(id) }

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
  const undo = () => {
    const r = removed
    if (!r) return
    setRemoved(null)
    if (r.part === null) { put([...parts.slice(0, r.at), r.gone, ...parts.slice(r.at)]); return }
    inPart(r.part, p => ({ ...p, rows: [...p.rows.slice(0, r.at), r.row, ...p.rows.slice(r.at)] }))
  }
  // Undo appears where the line was, so the eye does not have to hunt.
  const undoBar = (what: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityLiveRegion="polite"><T size={14} tone="muted">{what} deleted.</T><Link label="Undo" onPress={undo} /></View>
  )
  const undoAt = (part: string, at: number, of: number) => (removed?.part === part && Math.min(removed.at, of) === at ? undoBar('Line') : null)
  const undoPart = (at: number) => (removed?.part === null && Math.min(removed.at, parts.length) === at ? undoBar('Section') : null)

  return (
    <View style={{ gap: 22 }}>
      {parts.map((p, i) => (
        <View key={p.id} style={{ gap: 8 }}>
          {undoPart(i)}
          <Input ref={hold(p.id)} value={p.heading} onChangeText={v => inPart(p.id, x => ({ ...x, heading: v.replace(/\s*\r?\n\s*/g, ' ') }))} placeholder="Heading" multiline scrollEnabled={false}
            submitBehavior="submit" returnKeyType="next" onSubmitEditing={() => { if (p.rows[0]?.text === '') inputs.current.get(p.rows[0].id)?.focus(); else addLine(p.id, 0) }}
            accessibilityLabel={`Heading of section ${i + 1}`} style={[box, { fontFamily: font(700), fontSize: size(18) }]} />
          {p.rows.map((r, j) => (
            <Fragment key={r.id}>
              {undoAt(p.id, j, p.rows.length)}
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
                <Input ref={hold(r.id)} value={r.text} onChangeText={v => typed(p.id, j, v)} placeholder="Your line" multiline scrollEnabled={false}
                  submitBehavior="submit" returnKeyType="next" onSubmitEditing={() => addLine(p.id, j + 1)}
                  onKeyPress={e => {
                    if (e.nativeEvent.key !== 'Backspace' || r.text) return
                    focus.current = j > 0 ? p.rows[j - 1].id : p.id
                    inPart(p.id, x => ({ ...x, rows: x.rows.filter(y => y.id !== r.id) }))
                  }}
                  accessibilityLabel={`Section ${i + 1}, line ${j + 1}`} style={[box, { flex: 1, fontSize: size(17) }]} />
                <Pressable onPress={() => { setRemoved({ part: p.id, at: j, row: r }); inPart(p.id, x => ({ ...x, rows: x.rows.filter(y => y.id !== r.id) })) }}
                  accessibilityRole="button" accessibilityLabel={`Delete line ${j + 1} of section ${i + 1}`} style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
                  <CloseIcon color={c.fgMuted} />
                </Pressable>
              </View>
            </Fragment>
          ))}
          {undoAt(p.id, p.rows.length, p.rows.length)}
          <View style={{ flexDirection: 'row', gap: 20 }}>
            <Link label="Add a line" accessibilityLabel={`Add a line to section ${i + 1}`} onPress={() => addLine(p.id, p.rows.length)} />
            {p.rows.length === 0 ? <Link label="Delete this section" onPress={() => { setRemoved({ part: null, at: i, gone: p }); put(parts.filter(x => x.id !== p.id)) }} /> : null}
          </View>
        </View>
      ))}
      {undoPart(parts.length)}
      <View style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 4 }}>
        <Link label="Add a section" onPress={() => { const id = newId(); focus.current = id; put([...parts, { id, heading: '', rows: [{ id: newId(), text: '' }] }]) }} />
      </View>
    </View>
  )
}
