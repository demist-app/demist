// All the student's dates. When things are due; My Space is what they mean to
// do on which day.
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { capture } from '../lib/analytics'
import { dueWords, inOrder, localDate, type Deadline } from '../lib/shared/deadlines'
import { addDeadline, loadDeadlines } from '../lib/studyPlan'
import { Card, haptic, ModalBar, Screen, SectionLabel, T, Title } from '../components/ui'
import { Link, Problem, Tick, Waiting } from '../components/bits'
import { DateForm, NOT_SAVED, put, useChanges } from '../components/home/Dates'

export default function Dates() {
  const [dates, setDates] = useState<Deadline[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const { change, remove, say, status } = useChanges(setDates)
  const load = useCallback(async () => { const d = await loadDeadlines(); setFailed(!d); if (d) setDates(d) }, [])
  useEffect(() => { void load() }, [load])
  const today = localDate(new Date())
  const open = inOrder(dates ?? []), done = (dates ?? []).filter(d => d.status === 'done').reverse()

  return (
    <Screen>
      <ModalBar label="Done" />
      <Title sub="When things are due. To plan what to do today, use My Space.">Dates</Title>
      {failed && !dates ? <Problem text="Your dates could not be loaded." retry={() => void load()} /> : !dates ? <Waiting /> : (
        <>
          {open.length ? (
            <View style={{ gap: 10 }}>
              {open.map(d => (
                <Card key={d.id} style={{ paddingVertical: 10 }}>
                  {editing === d.id ? (
                    <DateForm title={d.title} due={d.due_on ?? ''} save="Save" onCancel={() => setEditing(null)}
                      onSave={async (title, due) => { const ok = await change(d, { title, due_on: due }); if (ok) setEditing(null); return ok }} />
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
                      <Tick on={false} label={`${d.title}: done`} onPress={() => { haptic.success(); capture('deadline_done', { from: 'list', platform: 'ios' }); void change(d, { status: 'done' }, `Done: ${d.title}.`) }} />
                      <View style={{ flex: 1, paddingTop: 10 }}>
                        <T size={16} weight={600}>{d.title}</T>
                        <T size={14} tone="muted">{dueWords(d.due_on, today)}{d.module ? `, ${d.module}` : ''}</T>
                        {d.quote ? <T size={14} tone="muted" style={{ marginTop: 4 }}>“{d.quote}”</T> : null}
                        <View style={{ flexDirection: 'row', gap: 20 }}>
                          <Link label="Change" accessibilityLabel={`Change ${d.title}`} onPress={() => setEditing(d.id)} />
                          <Link label="Delete" accessibilityLabel={`Delete ${d.title}`} onPress={() => void remove(d)} />
                        </View>
                      </View>
                    </View>
                  )}
                </Card>
              ))}
            </View>
          ) : <T tone="muted">Nothing here yet. When a lecturer says something is due, Demist offers it on the Record screen.</T>}
          {status}
          <SectionLabel>Add a date</SectionLabel>
          <Card>
            <DateForm title="" due="" save="Add" onSave={async (title, due) => {
              const row = await addDeadline({ title, due_on: due })
              if (!row) { say(NOT_SAVED); return false }
              put(setDates, row); say(`Added ${title}.`); capture('deadline_added', { from: 'hand', dated: !!due, platform: 'ios' })
              return true
            }} />
          </Card>
          {done.length ? (
            <View style={{ marginTop: 12 }}>
              <Link label={showDone ? 'Hide what is done' : `Done (${done.length})`} onPress={() => setShowDone(!showDone)} />
              {showDone ? done.slice(0, 50).map(d => (
                <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10 }}>
                  <Tick on label={`${d.title}: not done after all`} onPress={() => void change(d, { status: 'open' })} />
                  <T tone="muted" style={{ flex: 1 }} numberOfLines={1}>{d.title}</T>
                  <Link label="Delete" accessibilityLabel={`Delete ${d.title}`} onPress={() => void remove(d)} />
                </View>
              )) : null}
            </View>
          ) : null}
        </>
      )}
    </Screen>
  )
}
