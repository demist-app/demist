// Dates things are due, as web/components/home/Dates.tsx. A date found in a
// lecture is offered, never added: the lecturer's own sentence is shown, the
// guessed day can be changed, and "Not a deadline" is remembered.
import { useState, type Dispatch, type SetStateAction } from 'react'
import { View } from 'react-native'
import { usePrefs } from '../../lib/prefs'
import { capture } from '../../lib/analytics'
import { dueWords, type Deadline, type Suggestion } from '../../lib/shared/deadlines'
import { addDeadline, changeDeadline, removeDeadline } from '../../lib/studyPlan'
import { Button, Card, haptic, Input, T } from '../ui'
import { Link, Tick, useBox } from '../bits'
import { DateField } from '../DateField'

export type SetDates = Dispatch<SetStateAction<Deadline[] | null>>
export const NOT_SAVED = 'That was not saved. Check your connection and try again.'
export const put = (setDates: SetDates, d: Deadline) => setDates(prev => [...(prev ?? []).filter(x => x.id !== d.id), d])

// Held by the screen, not the card: ticking the last date takes the card
// away, and Undo has to outlive it.
export function useChanges(setDates: SetDates) {
  const [message, setMessage] = useState('')
  const [undo, setUndo] = useState<(() => Promise<boolean>) | null>(null)
  const say = (text: string, back?: () => Promise<boolean>) => { setMessage(text); setUndo(() => back ?? null) }
  const change = async (d: Deadline, patch: Partial<Pick<Deadline, 'title' | 'due_on' | 'status'>>, said = ''): Promise<boolean> => {
    if (!await changeDeadline(d.id, patch)) { say(NOT_SAVED); return false }
    put(setDates, { ...d, ...patch })
    say(said, said ? async () => { const was = { title: d.title, due_on: d.due_on, status: d.status }; if (!await changeDeadline(d.id, was)) return false; put(setDates, d); return true } : undefined)
    return true
  }
  const remove = async (d: Deadline) => {
    if (!await removeDeadline(d.id)) { say(NOT_SAVED); return }
    setDates(prev => (prev ?? []).filter(x => x.id !== d.id))
    capture('deadline_removed', { platform: 'ios' })
    say(`Deleted ${d.title}.`, async () => { const back = await addDeadline(d); if (back) put(setDates, back); return !!back })
  }
  const status = message ? (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 6, marginHorizontal: 4 }}>
      <T size={14} tone="muted">{message}</T>
      {undo ? <Link label="Undo" onPress={() => void undo().then(ok => say(ok ? '' : NOT_SAVED))} /> : null}
    </View>
  ) : null
  return { change, remove, say, status }
}

export function DatesCard({ today, open, suggestion, setDates, change, onAll }: {
  today: string; open: Deadline[]; suggestion: Suggestion | null; setDates: SetDates
  change: ReturnType<typeof useChanges>['change']; onAll: () => void
}) {
  return (
    <Card>
      <T size={16} weight={700} accessibilityRole="header">Coming up</T>
      {open.slice(0, 3).map(d => (
        <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Tick on={false} label={`${d.title}: done`} onPress={() => { haptic.success(); capture('deadline_done', { from: 'home', platform: 'ios' }); void change(d, { status: 'done' }, `Done: ${d.title}.`) }} />
          <T style={{ flex: 1 }} numberOfLines={2}>{d.title}</T>
          <T size={13} tone="muted">{dueWords(d.due_on, today)}</T>
        </View>
      ))}
      {open.length > 3 ? <Link label={`${open.length - 3} more`} onPress={onAll} /> : null}
      {suggestion ? <Offer key={suggestion.key} s={suggestion} today={today} setDates={setDates} divided={open.length > 0} /> : null}
    </Card>
  )
}

function Offer({ s, today, setDates, divided }: { s: Suggestion; today: string; setDates: SetDates; divided: boolean }) {
  const { c } = usePrefs()
  const box = useBox()
  const [title, setTitle] = useState(s.title)
  const [due, setDue] = useState(s.due ?? '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const answer = async (yes: boolean) => {
    if (busy || (yes && !title.trim())) return
    setBusy(true); setFailed(false)
    // A refusal keeps a code for the sentence and none of its words.
    const row = await addDeadline(yes
      ? { key: s.key, session_id: s.session_id, title: title.trim().slice(0, 200), quote: s.quote.slice(0, 400), module: s.module?.slice(0, 120) ?? null, due_on: due || null }
      : { key: s.key, session_id: s.session_id, title: 'Not a deadline', status: 'hidden' })
    setBusy(false)
    if (!row) { setFailed(true); return }
    capture(yes ? 'deadline_added' : 'deadline_refused', yes ? { from: 'lecture', guessed: !!s.due, changed: (s.due ?? '') !== due, dated: !!due, platform: 'ios' } : { guessed: !!s.due, platform: 'ios' })
    put(setDates, row)
  }
  return (
    <View style={[{ marginTop: 8, gap: 10 }, divided && { paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border }]}>
      <T>Your lecturer said: “{s.quote}” Add it to your list?</T>
      <Input value={title} onChangeText={setTitle} maxLength={200} accessibilityLabel="What is due" style={[box, { backgroundColor: c.dark ? c.surface2 : c.bg }]} />
      <DateField label="Due" value={due} onChange={setDue} min={today} optional />
      <T size={13} tone="muted">{s.due ? 'The day is a guess from that sentence, so check it.' : 'No clear day was said. Add one if you know it.'}</T>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Add" disabled={busy || !title.trim()} onPress={() => void answer(true)} style={{ minHeight: 44 }} />
        <Button kind="quiet" label="Not a deadline" disabled={busy} onPress={() => void answer(false)} style={{ minHeight: 44 }} />
      </View>
      {failed ? <T size={14}>{NOT_SAVED}</T> : null}
    </View>
  )
}

export function DateForm({ title: t0, due: d0, save, onSave, onCancel }: { title: string; due: string; save: string; onSave: (title: string, due: string | null) => Promise<boolean>; onCancel?: () => void }) {
  const box = useBox()
  const [title, setTitle] = useState(t0)
  const [due, setDue] = useState(d0)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (busy || !title.trim()) return
    setBusy(true)
    const ok = await onSave(title.trim(), due || null)
    setBusy(false)
    if (ok && !onCancel) { setTitle(''); setDue('') }
  }
  return (
    <View style={{ gap: 8 }}>
      <Input value={title} onChangeText={setTitle} maxLength={200} placeholder="What is due" accessibilityLabel="What is due" returnKeyType="done" style={box} />
      <DateField label="Due (if you know)" value={due} onChange={setDue} optional />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button kind="secondary" label={save} disabled={busy || !title.trim()} onPress={() => void submit()} style={{ minHeight: 44 }} />
        {onCancel ? <Button kind="quiet" label="Cancel" onPress={onCancel} style={{ minHeight: 44 }} /> : null}
      </View>
    </View>
  )
}
