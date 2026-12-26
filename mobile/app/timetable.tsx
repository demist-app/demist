// A student's classes, as web/app/(app)/timetable. A calendar file is read on
// this phone. People's calendars hold private things too, so nothing is saved
// until they tick it, and what they leave unticked never leaves the phone.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, Switch, View } from 'react-native'
import { usePrefs } from '../lib/prefs'
import { capture } from '../lib/analytics'
import { day } from '../lib/format'
import { pickFiles } from '../lib/files'
import { decodeText } from '../lib/shared/captions'
import { endOf, type ClassEntry } from '../lib/shared/classNow'
import { byHand, clock, groupClasses, MAX_ENTRIES, MAX_FILE_BYTES, readCalendar, toSave, type ClassGroup, type NewEntry } from '../lib/shared/timetable'
import { localDate } from '../lib/shared/deadlines'
import { loadClasses, removeClasses, saveClasses } from '../lib/studyPlan'
import { Button, Input, ListGroup, ListRow, ModalBar, Screen, T, Title } from '../components/ui'
import { Link, Problem, Sheet, Tick, useBox, Waiting } from '../components/bits'
import { DateField } from '../components/DateField'
import { NOT_SAVED } from '../components/home/Dates'

const DAY = 86_400_000
const WHY: Record<string, string> = {
  too_big: 'That file is too big to read here. Files up to 5 MB work.',
  zip: 'That is a zip file. Open it in the Files app first, then choose the file inside that ends in .ics.',
  not_calendar: 'That does not look like a calendar file. Look for one that ends in .ics.',
  empty: 'That calendar file has nothing in it.',
  unreadable: 'That file could not be opened. Try downloading it again.',
}
interface Found { groups: ClassGroup[]; notes: string[] }
const monday = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d }

export default function Timetable() {
  const [classes, setClasses] = useState<ClassEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [week, setWeek] = useState(() => monday(Date.now()).getTime())
  const [problem, setProblem] = useState('')
  const [reading, setReading] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  const [adding, setAdding] = useState(false)
  const [help, setHelp] = useState(false)
  const [undo, setUndo] = useState<{ text: string; back: (() => Promise<boolean>) | null } | null>(null)

  const load = useCallback(async () => { const list = await loadClasses(); setFailed(!list); if (list) setClasses(list) }, [])
  useEffect(() => { void load(); capture('timetable_viewed', { platform: 'ios' }) }, [load])

  const days = useMemo(() => {
    const end = new Date(week); end.setDate(end.getDate() + 7)
    const by = new Map<string, ClassEntry[]>()
    for (const x of classes ?? []) {
      const t = Date.parse(x.starts_at)
      if (t >= week && t < end.getTime()) { const k = localDate(new Date(t)); by.set(k, [...(by.get(k) ?? []), x]) }
    }
    return [...by]
  }, [classes, week])
  const move = (weeks: number) => { const d = new Date(week); d.setDate(d.getDate() + weeks * 7); setWeek(monday(d.getTime()).getTime()) }
  const thisWeek = monday(Date.now()).getTime()

  const choose = async () => {
    setProblem('')
    try {
      const [file] = await pickFiles()
      if (!file) return
      setReading(true)
      // Lets "Reading" appear: a large file holds the screen for a moment.
      await new Promise(r => setTimeout(r, 30))
      const r = file.size > MAX_FILE_BYTES ? { ok: false as const, why: 'too_big' as const } : readCalendar(decodeText(await file.bytes()))
      if (!r.ok) { setProblem(WHY[r.why]); capture('timetable_file_refused', { why: r.why, platform: 'ios' }); return }
      capture('timetable_file_read', { entries: r.entries.length, timetable_file: r.timetableFile, all_day: r.allDay, cancelled: r.cancelled, once_only: r.onceOnly, unreadable: r.unreadable, platform: 'ios' })
      if (!r.entries.length) { setProblem('There is nothing in that file for the next 6 months. If your new timetable is out, download the file again.'); return }
      setFound({
        groups: groupClasses(r.entries, r.timetableFile),
        notes: [
          r.allDay ? `${r.allDay} all-day ${r.allDay === 1 ? 'event was' : 'events were'} left out.` : '',
          r.onceOnly ? `${r.onceOnly} ${r.onceOnly === 1 ? 'event repeats' : 'events repeat'} in a way Demist cannot follow, so only the first date is here.` : '',
          r.unreadable ? `${r.unreadable} ${r.unreadable === 1 ? 'event' : 'events'} could not be read.` : '',
        ].filter(Boolean),
      })
    } catch (e) { console.error('[demist] calendar file:', e); setProblem(WHY.unreadable); capture('timetable_file_refused', { why: 'threw', platform: 'ios' }) } finally { setReading(false) }
  }

  const save = async (entries: NewEntry[], opts?: Parameters<typeof saveClasses>[1]): Promise<boolean> => { const ok = await saveClasses(entries, opts); await load(); return ok }
  const remove = async (list: ClassEntry[], text: string) => {
    const ok = await removeClasses(list.map(x => x.id))
    await load()
    if (ok) capture('timetable_removed', { entries: list.length, platform: 'ios' })
    setUndo(ok ? { text, back: () => save(list.map(({ id: _id, ...x }) => x)) } : { text: NOT_SAVED, back: null })
  }
  const pick = (x: ClassEntry) => {
    const all = (classes ?? []).filter(y => y.title === x.title)
    Alert.alert(x.title, `${day(x.starts_at)}, ${clock(x.starts_at)}${x.ends_at ? ` to ${clock(x.ends_at)}` : ''}${x.location ? `, ${x.location}` : ''}`, [
      { text: 'Remove this one', onPress: () => void remove([x], `Removed ${x.title} on ${day(x.starts_at)}.`) },
      ...(all.length > 1 ? [{ text: `Remove all ${all.length}`, onPress: () => void remove(all, `Removed ${all.length} classes called ${x.title}.`) }] : []),
      { text: 'Close', style: 'cancel' as const },
    ])
  }
  const clear = () => Alert.alert('Remove the whole timetable?', `This takes away ${classes!.length} ${classes!.length === 1 ? 'class' : 'classes'}. Your lectures and notes stay as they are.`, [
    { text: 'Keep it', style: 'cancel' }, { text: 'Remove it', style: 'destructive', onPress: () => void remove(classes!, 'Your timetable has been removed.') },
  ])
  const ahead = (classes ?? []).filter(x => endOf(x) > Date.now())

  return (
    <Screen>
      <ModalBar label="Done" />
      <Title sub="Demist shows your next class on the Record screen and names each lecture when you record it.">Timetable</Title>
      {failed && !classes ? <Problem text="Your timetable could not be loaded." retry={() => void load()} /> : !classes ? <Waiting /> : (
        <>
          <View style={{ gap: 10 }}>
            <Button kind={ahead.length ? 'secondary' : 'primary'} label={reading ? 'Reading your file' : 'Import a calendar file'} loading={reading} onPress={() => void choose()} />
            <Button kind="secondary" label="Add a class" onPress={() => setAdding(true)} />
          </View>
          {problem ? <View accessibilityLiveRegion="assertive" style={{ marginTop: 12 }}><T>{problem}</T></View> : null}
          <Link label={help ? 'Hide this' : 'Where to find the file'} onPress={() => setHelp(!help)} />
          {help ? (
            <View style={{ gap: 8 }}>
              <T size={14} tone="muted">In your university timetable, look for Export, Download or iCal. It gives you a file ending in .ics. Save it to the Files app.</T>
              <T size={14} tone="muted">Google Calendar gives a zip file. Tap it in the Files app to open it, then choose the .ics file inside.</T>
              <T size={14} tone="muted">The file is read on this phone. Only the classes you tick are saved.</T>
            </View>
          ) : null}
          {undo ? (
            <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 8 }}>
              <T size={14}>{undo.text}</T>
              {undo.back ? <Link label="Undo" onPress={() => void undo.back!().then(ok => setUndo(ok ? null : { text: NOT_SAVED, back: undo.back }))} /> : null}
            </View>
          ) : null}
          {classes.length > 0 ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }}>
                <Link label="Earlier" disabled={week <= thisWeek} onPress={() => move(-1)} />
                <T weight={700} accessibilityRole="header">{week === thisWeek ? 'This week' : `Week of ${day(new Date(week).toISOString())}`}</T>
                <Link label="Later" disabled={week + 7 * DAY > Date.parse(classes[classes.length - 1].starts_at)} onPress={() => move(1)} />
              </View>
              {!days.length ? <T tone="muted" center style={{ paddingVertical: 24 }}>No classes this week.</T> : null}
              {days.map(([k, list]) => (
                <View key={k} style={{ marginTop: 12 }}>
                  <T size={13} weight={600} tone="muted" style={{ marginBottom: 8, marginLeft: 4 }}>{day(list[0].starts_at)}</T>
                  <ListGroup>{list.map(x => <ListRow key={x.id} title={x.title} sub={x.location ?? undefined} detail={clock(x.starts_at)} chevron={false} onPress={() => pick(x)} accessibilityHint="Shows the class, and lets you remove it" />)}</ListGroup>
                </View>
              ))}
              <View style={{ marginTop: 20 }}><Link label="Remove the whole timetable" onPress={clear} /></View>
            </>
          ) : null}
        </>
      )}
      {found && classes ? <Preview found={found} existing={classes} onClose={() => setFound(null)} onSave={(e, progress) => save(e, { replacing: classes, progress })} onDone={n => { setFound(null); setUndo({ text: `${n} ${n === 1 ? 'class' : 'classes'} saved.`, back: null }) }} /> : null}
      {adding && classes ? <AddClass room={MAX_ENTRIES - classes.length} onClose={() => setAdding(false)} onSave={save} /> : null}
    </Screen>
  )
}

function Preview({ found, existing, onClose, onSave, onDone }: {
  found: Found; existing: ClassEntry[]; onClose: () => void; onSave: (e: NewEntry[], progress: (n: number) => void) => Promise<boolean>; onDone: (n: number) => void
}) {
  const [ticked, setTicked] = useState(() => new Set(found.groups.filter(g => g.looksLikeClass).map(g => g.key)))
  const [done, setDone] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const flip = (k: string) => setTicked(prev => { const n = new Set(prev); if (!n.delete(k)) n.add(k); return n })
  // Classes already saved from this same calendar are replaced, so they take no extra room.
  const { entries, left } = useMemo(() => {
    const uids = new Set(found.groups.filter(g => ticked.has(g.key)).flatMap(g => g.entries.map(e => e.uid)))
    return toSave(found.groups, ticked, MAX_ENTRIES - existing.filter(x => !uids.has(x.uid)).length)
  }, [found, ticked, existing])
  const save = async () => {
    setFailed(false); setDone(0)
    const ok = await onSave(entries, setDone)
    setDone(null)
    if (!ok) { setFailed(true); return }
    capture('timetable_imported', { classes: ticked.size, entries: entries.length, offered: found.groups.length, platform: 'ios' })
    onDone(ticked.size)
  }
  return (
    <Sheet title="Which of these are your classes?" onClose={onClose} footer={
      <Button label={done !== null ? `Saving ${done} of ${entries.length}` : ticked.size ? `Save ${ticked.size} ${ticked.size === 1 ? 'class' : 'classes'}` : 'Tick your classes'} disabled={!entries.length || done !== null} onPress={() => void save()} />
    }>
      <T tone="muted">Only what you tick is saved. Everything else in the file stays on this phone.</T>
      <ListGroup>
        {found.groups.map(g => (
          <Pressable key={g.key} onPress={() => flip(g.key)} accessible={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
            <Tick on={ticked.has(g.key)} label={`${g.title}, ${g.when}`} onPress={() => flip(g.key)} />
            <View style={{ flex: 1 }}>
              <T weight={600}>{g.title}</T>
              <T size={13} tone="muted">{g.when}{g.count > 1 ? `, ${g.count} times` : ''}</T>
            </View>
          </Pressable>
        ))}
      </ListGroup>
      {[...found.notes, left ? `Demist keeps ${MAX_ENTRIES} classes, so the last ${left} are left out.` : ''].filter(Boolean).map(n => <T key={n} size={14} tone="muted">{n}</T>)}
      {failed ? <T>Not everything was saved. Check your connection and press the button again: nothing will be added twice.</T> : null}
    </Sheet>
  )
}

function AddClass({ room, onClose, onSave }: { room: number; onClose: () => void; onSave: (e: NewEntry[]) => Promise<boolean> }) {
  const { c } = usePrefs()
  const box = useBox()
  const [title, setTitle] = useState('')
  const [where, setWhere] = useState('')
  const [date, setDate] = useState(() => localDate(new Date()))
  const [start, setStart] = useState('10:00')
  const [end, setEnd] = useState('11:00')
  const [weekly, setWeekly] = useState(true)
  const [until, setUntil] = useState(() => localDate(new Date(Date.now() + 77 * DAY)))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  // Pressing Add twice saves one class. It only has to differ within one account.
  const [uid] = useState(() => `hand-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`)
  const save = async () => {
    if (busy) return
    if (end <= start) { setProblem('The end time has to be after the start time.'); return }
    if (weekly && until < date) { setProblem('The last date has to be after the first one.'); return }
    const entries = byHand({ title, room: where, date, start, end, until: weekly ? until : null }, uid)
    if (!entries.length) { setProblem('Add a name, a day and both times.'); return }
    if (entries.length > room) { setProblem(`Your timetable is full. Demist keeps ${MAX_ENTRIES} classes.`); return }
    setBusy(true); setProblem('')
    const ok = await onSave(entries)
    setBusy(false)
    if (!ok) { setProblem(NOT_SAVED); return }
    capture('timetable_class_added', { weekly, entries: entries.length, platform: 'ios' })
    onClose()
  }
  return (
    <Sheet title="Add a class" onClose={onClose}>
      <Input value={title} onChangeText={setTitle} maxLength={200} placeholder="Name, such as Cognitive Psychology" accessibilityLabel="Name of the class" returnKeyType="done" style={box} />
      <Input value={where} onChangeText={setWhere} maxLength={200} placeholder="Room (optional)" accessibilityLabel="Room, optional" returnKeyType="done" style={box} />
      <View>
        <DateField label={weekly ? 'First date' : 'Date'} value={date} onChange={setDate} />
        <DateField label="Starts" mode="time" value={start} onChange={setStart} />
        <DateField label="Ends" mode="time" value={end} onChange={setEnd} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }}>
          <T weight={500}>Every week</T>
          <Switch value={weekly} onValueChange={setWeekly} trackColor={{ true: c.accentSolid }} accessibilityLabel="Every week" />
        </View>
        {weekly ? <><DateField label="Last date" value={until} onChange={setUntil} /><T size={13} tone="muted">Up to 6 months from the first date.</T></> : null}
      </View>
      {problem ? <View accessibilityLiveRegion="assertive"><T>{problem}</T></View> : null}
      <Button label={busy ? 'Saving' : 'Add class'} disabled={busy || !title.trim()} onPress={() => void save()} />
    </Sheet>
  )
}
