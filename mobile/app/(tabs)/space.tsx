// My Space on iPhone, the same three parts as web/app/(app)/space/page.tsx:
// what helps right now (their toolbox), one thing at a time (priorities) and
// words for when it's hard. Same rules: one glance should be enough, nothing
// scores or guilts, nothing moves a task on its own, how they feel is never
// stored, and nothing they write reaches analytics.
//
// 2026-12-02 redesign: one part at a time behind a segmented control, so the
// tab reads as a calm space rather than one long form. Lists are iOS inset
// groups; a row's actions appear when it is tapped, and removing anything
// asks once, inline (no swipe gestures to discover).
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { LayoutAnimation, Linking, Pressable, ScrollView, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Line, Path } from 'react-native-svg'
import { usePrefs } from '../../lib/prefs'
import { useAccount } from '../../lib/account'
import { capture } from '../../lib/analytics'
import { radius } from '../../lib/theme'
import {
  Button, Card, Chip, Input, ListGroup, Mark, ProfileButton, ReadAloud, Segmented, T, Title, haptic, useReducedMotion,
} from '../../components/ui'
import { CheckIcon, ChevronIcon, LeafIcon } from '../../components/icons'
import { FEELINGS, TOPICS, CRISIS_LINES, type Feeling, type Topic } from '../../lib/shared/mySpaceContent'
import {
  loadSpace, insertRow, updateRow, deleteRow, localDay, TASK_COLS, TOOLBOX_COLS, MESSAGE_COLS,
  type SpaceTask, type ToolboxItem, type SpaceMessage,
} from '../../lib/mySpace'

type When = 'today' | 'tomorrow' | 'later'
const WHEN_LABEL: Record<When, string> = { today: 'Today', tomorrow: 'Tomorrow', later: 'Later' }
const WHENS: When[] = ['today', 'tomorrow', 'later']

type Part = 'now' | 'plan' | 'words'
const PARTS: { value: Part; label: string }[] = [
  { value: 'now', label: 'Right now' },
  { value: 'plan', label: 'Priorities' },
  { value: 'words', label: 'Words' },
]

function whenOf(t: SpaceTask, today: string, tomorrow: string): When {
  if (!t.plan_date) return 'later'
  if (t.plan_date <= today) return 'today'
  if (t.plan_date === tomorrow) return 'tomorrow'
  return 'later'
}

// Rows opening and closing ease into place, except under Reduce Motion.
function useEase() {
  const reduced = useReducedMotion()
  return useCallback(() => { if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut) }, [reduced])
}

const stroke = { fill: 'none', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
function StarIcon({ color, filled, size = 20 }: { color: string; filled: boolean; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...stroke} stroke={color} fill={filled ? color : 'none'}>
      <Path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" />
    </Svg>
  )
}
function PlusIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...stroke} stroke={color} strokeWidth={2.2}>
      <Line x1="12" y1="5" x2="12" y2="19" /><Line x1="5" y1="12" x2="19" y2="12" />
    </Svg>
  )
}

export default function MySpace() {
  const { session } = useAccount()
  const { c } = usePrefs()
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [tasks, setTasks] = useState<SpaceTask[]>([])
  const [toolbox, setToolbox] = useState<ToolboxItem[]>([])
  const [messages, setMessages] = useState<SpaceMessage[]>([])
  const [part, setPart] = useState<Part>('now')
  const scroll = useRef<ScrollView>(null)
  const opened = useRef(false)

  // Reloaded on every visit to the tab, so changes made on the website show up.
  useFocusEffect(useCallback(() => {
    if (!session?.user.id) return
    void loadSpace().then(data => {
      if (!data) { setState('failed'); return }
      setTasks(data.tasks); setToolbox(data.toolbox); setMessages(data.messages)
      setState('ready')
      if (!opened.current) { opened.current = true; capture('my_space_opened', { tasks: data.tasks.length }) }
    })
  }, [session?.user.id]))

  const show = (p: Part) => { setPart(p); scroll.current?.scrollTo({ y: 0, animated: false }) }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Title right={<ProfileButton />} sub="Just for you. Nobody else can see what you write here.">My Space</Title>

        {state === 'loading' && (
          <View style={{ paddingVertical: 48, alignItems: 'center', gap: 14 }}>
            <Mark size={30} />
            <T tone="muted">Opening your space…</T>
          </View>
        )}
        {state === 'failed' && (
          <Card><T>My Space could not open just now. Check your connection, then come back to this tab.</T></Card>
        )}
        {state === 'ready' && (
          <>
            <Segmented<Part> value={part} onChange={show} options={PARTS} style={{ marginBottom: 22 }} />
            {part === 'now' && <RightNow toolbox={toolbox} setToolbox={setToolbox} onMakeTodaySmaller={() => show('plan')} />}
            {part === 'plan' && <Priorities tasks={tasks} setTasks={setTasks} />}
            {part === 'words' && <Words messages={messages} setMessages={setMessages} />}
          </>
        )}

        <CrisisLines />
      </ScrollView>
    </SafeAreaView>
  )
}

// ── Small shared pieces ──────────────────────────────────────────────────────

function Heading({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <View accessibilityRole="header"><T size={20} weight={700} style={{ letterSpacing: -0.3 }}>{children}</T></View>
      {sub ? <T tone="muted" style={{ marginTop: 4 }}>{sub}</T> : null}
    </View>
  )
}

function GroupLabel({ children, first, sub }: { children: ReactNode; first?: boolean; sub?: string }) {
  return (
    <View style={{ marginTop: first ? 0 : 24, marginBottom: 8, marginHorizontal: 16 }}>
      <View accessibilityRole="header"><T size={13} weight={600} tone="muted">{children}</T></View>
      {sub ? <T size={14} tone="muted" style={{ marginTop: 2 }}>{sub}</T> : null}
    </View>
  )
}

// A rounded action under an opened row. 40pt tall with hit slop, so the
// target is 48pt.
function Action({ label, onPress, tone = 'accent', solid }: { label: string; onPress: () => void; tone?: 'accent' | 'danger' | 'muted'; solid?: boolean }) {
  const { c } = usePrefs()
  const bg = solid ? (tone === 'danger' ? c.danger : c.accentSolid) : tone === 'danger' ? c.dangerSoft : tone === 'muted' ? c.surface2 : c.accentSoft
  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => ({
        minHeight: 40, paddingHorizontal: 16, borderRadius: radius.pill, justifyContent: 'center',
        backgroundColor: bg, opacity: pressed ? 0.75 : 1,
        borderWidth: tone === 'muted' && !solid ? 1 : 0, borderColor: c.border,
      })}>
      <T size={14} weight={600} tone={solid ? 'onAccent' : tone === 'muted' ? 'fg' : tone}>{label}</T>
    </Pressable>
  )
}

function Actions({ children, indent = 16 }: { children: ReactNode; indent?: number }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingLeft: indent, paddingRight: 16, paddingBottom: 14 }}>{children}</View>
}

// "Remove this?" asked once, in place.
function ConfirmRemove({ what, verb = 'Remove', onRemove, onKeep, indent = 16 }: { what: string; verb?: string; onRemove: () => void; onKeep: () => void; indent?: number }) {
  return (
    <View style={{ paddingLeft: indent, paddingRight: 16, paddingBottom: 14, gap: 10 }} accessibilityLiveRegion="polite">
      <T size={14} tone="muted">{verb} {what}? This cannot be undone.</T>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Action label={verb} tone="danger" solid onPress={() => { haptic.firm(); onRemove() }} />
        <Action label="Keep" tone="muted" onPress={onKeep} />
      </View>
    </View>
  )
}

function useField() {
  const { c, font, size } = usePrefs()
  return {
    fontFamily: font(400), fontSize: size(16), color: c.fg, lineHeight: size(16) * 1.4,
    backgroundColor: c.dark ? c.surface2 : 'rgba(30,20,51,0.05)', borderRadius: radius.md,
    paddingHorizontal: 12, paddingTop: 11, paddingBottom: 11, minHeight: 46,
  }
}

// ── What would help right now? ────────────────────────────────────────────────

function RightNow({ toolbox, setToolbox, onMakeTodaySmaller }: {
  toolbox: ToolboxItem[]
  setToolbox: React.Dispatch<React.SetStateAction<ToolboxItem[]>>
  onMakeTodaySmaller: () => void
}) {
  const { c } = usePrefs()
  const ease = useEase()
  const [feeling, setFeeling] = useState<Feeling | null>(null)
  const items = toolbox.filter(t => t.feeling === feeling)

  const add = async (text: string) => {
    if (!feeling) return false
    const position = items.reduce((m, t) => Math.max(m, t.position), -1) + 1
    const row = await insertRow<ToolboxItem>('my_space_toolbox', { feeling, text, position }, TOOLBOX_COLS)
    if (row) { setToolbox(prev => [...prev, row]); capture('my_space_toolbox_added') }
    return !!row
  }
  const save = async (id: string, text: string) => {
    const ok = await updateRow('my_space_toolbox', id, { text })
    if (ok) setToolbox(prev => prev.map(t => t.id === id ? { ...t, text } : t))
    return ok
  }
  const remove = async (id: string) => {
    if (await deleteRow('my_space_toolbox', id)) { setToolbox(prev => prev.filter(t => t.id !== id)); capture('my_space_toolbox_removed') }
  }

  return (
    <View>
      <Heading>What would help right now?</Heading>
      <ListGroup>
        {FEELINGS.map(f => {
          const on = feeling === f.value
          return (
            <Pressable key={f.value} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={f.label}
              onPress={() => {
                haptic.tap(); ease()
                const next = on ? null : f.value
                setFeeling(next)
                // Which feeling is deliberately not recorded.
                if (next) capture('my_space_feeling_opened')
              }}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 16,
                backgroundColor: pressed ? c.accentSoft : 'transparent',
              })}>
              <T size={16} weight={on ? 600 : 400} tone={on ? 'accent' : 'fg'} style={{ flex: 1 }}>{f.label}</T>
              {on ? <CheckIcon color={c.accent} size={20} /> : null}
            </Pressable>
          )
        })}
      </ListGroup>

      {feeling ? (
        <View style={{ marginTop: 24 }}>
          {feeling === 'overwhelmed' && (
            <Card onPress={() => { haptic.tap(); onMakeTodaySmaller() }} accessibilityLabel="Make today smaller: choose one thing"
              style={{ marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.calmSoft, alignItems: 'center', justifyContent: 'center' }}>
                <LeafIcon color={c.calm} size={20} />
              </View>
              <View style={{ flex: 1 }}>
                <T weight={600}>Make today smaller</T>
                <T size={14} tone="muted" style={{ marginTop: 2 }}>Choose one thing for today.</T>
              </View>
              <ChevronIcon color={c.fgFaint} size={16} />
            </Card>
          )}
          <GroupLabel first={feeling !== 'overwhelmed'} sub="Try one. Change, remove or add to these so they fit what helps you.">Things to try</GroupLabel>
          <EditableList
            key={feeling}
            items={items.map(t => ({ id: t.id, text: t.text }))}
            onSave={save} onDelete={remove} onAdd={add}
            addLabel="Add something that helps you"
            empty="Nothing here yet. Add something that has helped you before."
          />
        </View>
      ) : (
        <T size={14} tone="muted" style={{ marginTop: 10, marginHorizontal: 16 }}>
          Choose how you feel to see things that might help. What you choose is not saved.
        </T>
      )}
    </View>
  )
}

// ── One thing at a time ───────────────────────────────────────────────────────

function Priorities({ tasks, setTasks }: {
  tasks: SpaceTask[]
  setTasks: React.Dispatch<React.SetStateAction<SpaceTask[]>>
}) {
  const { c, size } = usePrefs()
  const ease = useEase()
  const field = useField()
  const today = localDay(0)
  const tomorrow = localDay(1)
  const open = tasks.filter(t => !t.done_at)
  const done = tasks.filter(t => t.done_at).sort((a, b) => (b.done_at! > a.done_at! ? 1 : -1))
  const doneToday = done.filter(t => new Date(t.done_at!).toDateString() === new Date().toDateString())
  const [draft, setDraft] = useState('')
  const [draftWhen, setDraftWhen] = useState<When>('today')
  const [openId, setOpenId] = useState<string | null>(null)
  const dateFor = (w: When) => (w === 'today' ? today : w === 'tomorrow' ? tomorrow : null)

  const add = async () => {
    const title = draft.trim().slice(0, 200)
    if (!title) return
    const row = await insertRow<SpaceTask>('my_space_tasks', { title, plan_date: dateFor(draftWhen) }, TASK_COLS)
    if (row) { ease(); setTasks(prev => [...prev, row]); setDraft(''); capture('my_space_task_added', { when: draftWhen }) }
  }
  const patch = async (id: string, change: Partial<SpaceTask>) => {
    const ok = await updateRow('my_space_tasks', id, change)
    if (ok) { ease(); setTasks(prev => prev.map(t => t.id === id ? { ...t, ...change } : t)) }
    return ok
  }
  const remove = async (id: string) => {
    if (await deleteRow('my_space_tasks', id)) { ease(); setTasks(prev => prev.filter(t => t.id !== id)) }
  }
  const toggle = (id: string) => { ease(); setOpenId(o => (o === id ? null : id)) }

  return (
    <View>
      <Heading sub="You don’t have to do everything today. Choose what matters, and move the rest without guilt.">One thing at a time</Heading>

      {doneToday.length > 0 && (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, marginBottom: 14 }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.calm, alignItems: 'center', justifyContent: 'center' }}>
            <CheckIcon color={c.dark ? '#0F1E1F' : '#FFFFFF'} size={16} />
          </View>
          <T style={{ flex: 1 }}>You’ve done {doneToday.length === 1 ? 'one thing' : `${doneToday.length} things`} today.</T>
        </Card>
      )}

      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Input value={draft} onChangeText={setDraft} maxLength={200} placeholder="Add something to do"
            accessibilityLabel="Add something to do" returnKeyType="done" onSubmitEditing={() => void add()}
            style={[field, { flex: 1, fontSize: size(17) }]} />
          <Button label="Add" onPress={() => void add()} disabled={!draft.trim()} style={{ minHeight: 46, paddingHorizontal: 18 }} />
        </View>
        <Segmented<When> value={draftWhen} onChange={setDraftWhen} options={WHENS.map(w => ({ value: w, label: WHEN_LABEL[w] }))} />
      </Card>

      {WHENS.map(w => {
        const items = open.filter(t => whenOf(t, today, tomorrow) === w)
        // Tomorrow and Later only appear when something is in them.
        if (w !== 'today' && items.length === 0) return null
        return (
          <View key={w}>
            <GroupLabel>{WHEN_LABEL[w]}</GroupLabel>
            <ListGroup>
              {items.length === 0
                ? <View style={{ paddingHorizontal: 16, paddingVertical: 16 }}><T tone="muted">Nothing for today. That is allowed.</T></View>
                : items.map(t => (
                    <TaskRow key={t.id} task={t} when={w} open={openId === t.id} onToggle={() => toggle(t.id)}
                      onDone={async () => {
                        const ok = await patch(t.id, { done_at: new Date().toISOString() })
                        if (ok) capture('my_space_task_done')
                        return ok
                      }}
                      onMove={to => { setOpenId(null); void patch(t.id, { plan_date: dateFor(to) }) }}
                      onDeadline={() => void patch(t.id, { deadline: !t.deadline })}
                      onRename={title => patch(t.id, { title })}
                      onDelete={() => { setOpenId(null); void remove(t.id) }} />
                  ))}
            </ListGroup>
          </View>
        )
      })}

      {done.length > 0 && (
        <View>
          <GroupLabel>Done this week</GroupLabel>
          <ListGroup>
            {done.map(t => (
              <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingLeft: 16, paddingRight: 8, paddingVertical: 6 }}>
                <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: c.calm, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
                  <CheckIcon color={c.dark ? '#0F1E1F' : '#FFFFFF'} size={14} />
                </View>
                <T tone="muted" style={{ flex: 1, textDecorationLine: 'line-through' }}>{t.title}</T>
                <Pressable onPress={() => { haptic.tap(); void patch(t.id, { done_at: null }) }} accessibilityRole="button"
                  accessibilityLabel={`${t.title} is not done`}
                  style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                  <T size={14} weight={600} tone="accent">Not done</T>
                </Pressable>
              </View>
            ))}
          </ListGroup>
        </View>
      )}
    </View>
  )
}

function TaskRow({ task, when, open, onToggle, onDone, onMove, onDeadline, onRename, onDelete }: {
  task: SpaceTask; when: When; open: boolean; onToggle: () => void
  onDone: () => Promise<boolean>; onMove: (w: When) => void; onDeadline: () => void
  onRename: (title: string) => Promise<boolean>; onDelete: () => void
}) {
  const { c } = usePrefs()
  const field = useField()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [ticked, setTicked] = useState(false)
  const [text, setText] = useState(task.title)
  const others = WHENS.filter(w => w !== when)
  const commit = async () => { const t = text.trim(); if (t && await onRename(t)) setEditing(false) }

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingLeft: 4, paddingRight: 16 }}>
        {/* The circle shows the tick at once; the row moves to Done when it has saved. */}
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: ticked }} accessibilityLabel={`Mark ${task.title} as done`}
          disabled={ticked}
          onPress={async () => {
            haptic.success(); setTicked(true)
            if (!(await onDone())) setTicked(false)
          }}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{
            width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center',
            borderColor: ticked ? c.calm : c.accent, backgroundColor: ticked ? c.calm : 'transparent',
          }}>
            {ticked ? <CheckIcon color={c.dark ? '#0F1E1F' : '#FFFFFF'} size={14} /> : null}
          </View>
        </Pressable>
        {editing ? (
          <Input value={text} onChangeText={setText} maxLength={200} autoFocus accessibilityLabel="Edit task"
            returnKeyType="done" onSubmitEditing={() => void commit()} style={[field, { flex: 1, marginVertical: 8 }]} />
        ) : (
          <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}
            accessibilityLabel={task.deadline ? `${task.title}, deadline` : task.title} accessibilityHint="Shows options for this task"
            style={{ flex: 1, minHeight: 48, justifyContent: 'center', paddingVertical: 8 }}>
            <T size={16}>{task.title}</T>
            {task.deadline ? (
              <View style={{ alignSelf: 'flex-start', marginTop: 5, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: c.dangerSoft }}>
                <T size={12} weight={600} tone="danger">Deadline</T>
              </View>
            ) : null}
          </Pressable>
        )}
      </View>
      {editing ? (
        <Actions indent={52}>
          <Action label="Save" solid onPress={() => void commit()} />
          <Action label="Cancel" tone="muted" onPress={() => { setEditing(false); setText(task.title) }} />
        </Actions>
      ) : open && confirming ? (
        <ConfirmRemove what="this task" verb="Delete" indent={52} onRemove={onDelete} onKeep={() => setConfirming(false)} />
      ) : open ? (
        <Actions indent={52}>
          {others.map(w => <Action key={w} label={`Move to ${WHEN_LABEL[w].toLowerCase()}`} onPress={() => { haptic.tap(); onMove(w) }} />)}
          <Action label={task.deadline ? 'Not a deadline' : 'Mark as a deadline'} onPress={() => { haptic.tap(); onDeadline() }} />
          <Action label="Edit" onPress={() => { setEditing(true); setText(task.title) }} />
          <Action label="Delete" tone="danger" onPress={() => setConfirming(true)} />
        </Actions>
      ) : null}
    </View>
  )
}

// ── Words for when it's hard ─────────────────────────────────────────────────

function Words({ messages, setMessages }: {
  messages: SpaceMessage[]
  setMessages: React.Dispatch<React.SetStateAction<SpaceMessage[]>>
}) {
  const [topic, setTopic] = useState<Topic | 'favourites'>('favourites')
  const favourites = messages.filter(m => m.favourite)
  const active: Topic | 'favourites' = topic === 'favourites' && favourites.length === 0 ? 'life' : topic
  const shown = useMemo(() => active === 'favourites' ? favourites : messages.filter(m => m.topic === active), [active, messages, favourites])

  const add = async (text: string) => {
    const t: Topic = active === 'favourites' ? 'life' : active
    const row = await insertRow<SpaceMessage>('my_space_messages', { topic: t, text, favourite: active === 'favourites' }, MESSAGE_COLS)
    if (row) { setMessages(prev => [...prev, row]); capture('my_space_message_added') }
    return !!row
  }
  const save = async (id: string, text: string) => {
    const ok = await updateRow('my_space_messages', id, { text })
    if (ok) setMessages(prev => prev.map(m => m.id === id ? { ...m, text } : m))
    return ok
  }
  const remove = async (id: string) => {
    if (await deleteRow('my_space_messages', id)) setMessages(prev => prev.filter(m => m.id !== id))
  }
  const toggleFavourite = async (id: string) => {
    // Starring the first favourite should not swap the list being read.
    if (topic === 'favourites' && active !== 'favourites') setTopic(active)
    const m = messages.find(x => x.id === id)
    if (m && await updateRow('my_space_messages', id, { favourite: !m.favourite })) {
      setMessages(prev => prev.map(x => x.id === id ? { ...x, favourite: !x.favourite } : x))
    }
  }

  const chips: { value: Topic | 'favourites'; label: string }[] = [
    ...(favourites.length ? [{ value: 'favourites' as const, label: 'Favourites' }] : []),
    ...TOPICS,
  ]

  return (
    <View>
      <Heading sub="We wrote these to start you off. Keep the ones that help, change or remove the rest, and add your own.">Words for when it’s hard</Heading>
      {/* One line of topics that scrolls sideways, edge to edge. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist"
        style={{ marginHorizontal: -20, marginBottom: 14 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        {chips.map(ch => <Chip key={ch.value} label={ch.label} selected={active === ch.value} onPress={() => { haptic.tap(); setTopic(ch.value) }} />)}
      </ScrollView>
      <EditableList
        key={active}
        items={shown.map(m => ({ id: m.id, text: m.text, favourite: m.favourite }))}
        onSave={save} onDelete={remove} onAdd={add} onFavourite={toggleFavourite} readAloud
        addLabel="Add your own"
        empty="Nothing here yet. Add words that help you."
        large
      />
    </View>
  )
}

// ── Shared: a list where every item can be edited or removed ─────────────────

function EditableList({ items, onSave, onDelete, onAdd, onFavourite, readAloud, addLabel, empty, footer, large }: {
  items: { id: string; text: string; favourite?: boolean }[]
  onSave: (id: string, text: string) => Promise<boolean>
  onDelete: (id: string) => void
  onAdd: (text: string) => Promise<boolean>
  onFavourite?: (id: string) => void
  readAloud?: boolean
  addLabel: string
  empty: string
  footer?: string
  large?: boolean
}) {
  const { c } = usePrefs()
  const ease = useEase()
  const field = useField()
  const [openId, setOpenId] = useState<string | null>(null)
  const [mode, setMode] = useState<'actions' | 'edit' | 'confirm'>('actions')
  const [editText, setEditText] = useState('')
  const [adding, setAdding] = useState(false)
  const [newText, setNewText] = useState('')

  const openRow = (id: string | null) => { ease(); setOpenId(id); setMode('actions') }
  const commitEdit = async (id: string) => {
    const t = editText.trim().slice(0, 300)
    if (t && await onSave(id, t)) openRow(null)
  }
  const commitAdd = async () => {
    const t = newText.trim().slice(0, 300)
    if (t && await onAdd(t)) { haptic.press(); ease(); setNewText(''); setAdding(false) }
  }

  const rows: ReactNode[] = items.map(item => {
    const open = openId === item.id
    return (
      <View key={item.id}>
        {open && mode === 'edit' ? (
          <View style={{ padding: 12, gap: 12 }}>
            <Input value={editText} onChangeText={setEditText} maxLength={300} autoFocus multiline accessibilityLabel="Edit" style={field} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Action label="Save" solid onPress={() => void commitEdit(item.id)} />
              <Action label="Cancel" tone="muted" onPress={() => openRow(null)} />
            </View>
          </View>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 8 }}>
              <Pressable onPress={() => openRow(open ? null : item.id)} accessibilityRole="button" accessibilityState={{ expanded: open }}
                accessibilityLabel={item.text} accessibilityHint="Shows options to edit or remove"
                style={{ flex: 1, minHeight: 52, justifyContent: 'center', paddingLeft: 16, paddingRight: 8, paddingVertical: large ? 14 : 12 }}>
                <T size={large ? 17 : 16} style={{ lineHeight: (large ? 17 : 16) * 1.45 }}>{item.text}</T>
              </Pressable>
              {readAloud ? <View style={{ paddingHorizontal: 4 }}><ReadAloud text={item.text} label="Read this aloud" /></View> : null}
              {onFavourite ? (
                <Pressable onPress={() => { haptic.tap(); onFavourite(item.id) }} accessibilityRole="button"
                  accessibilityState={{ selected: !!item.favourite }}
                  accessibilityLabel={item.favourite ? 'Remove from favourites' : 'Add to favourites'}
                  style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                  <StarIcon color={item.favourite ? c.accent : c.fgFaint} filled={!!item.favourite} />
                </Pressable>
              ) : null}
            </View>
            {open && mode === 'confirm' ? (
              <ConfirmRemove what="this" onRemove={() => { onDelete(item.id); openRow(null) }} onKeep={() => setMode('actions')} />
            ) : open ? (
              <Actions>
                <Action label="Edit" onPress={() => { setEditText(item.text); setMode('edit') }} />
                <Action label="Remove" tone="danger" onPress={() => setMode('confirm')} />
              </Actions>
            ) : null}
          </>
        )}
      </View>
    )
  })

  if (items.length === 0) {
    rows.push(<View key="empty" style={{ paddingHorizontal: 16, paddingVertical: 16 }}><T tone="muted">{empty}</T></View>)
  }
  rows.push(adding ? (
    <View key="add" style={{ padding: 12, gap: 12 }}>
      <Input value={newText} onChangeText={setNewText} maxLength={300} autoFocus multiline placeholder={addLabel} accessibilityLabel={addLabel} style={field} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Action label="Add" solid onPress={() => void commitAdd()} />
        <Action label="Cancel" tone="muted" onPress={() => { ease(); setAdding(false); setNewText('') }} />
      </View>
    </View>
  ) : (
    <Pressable key="add" onPress={() => { ease(); openRow(null); setAdding(true) }} accessibilityRole="button" accessibilityLabel={addLabel}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, backgroundColor: pressed ? c.accentSoft : 'transparent' })}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <PlusIcon color={c.accent} size={16} />
      </View>
      <T weight={600} tone="accent">{addLabel}</T>
    </Pressable>
  ))

  return <ListGroup footer={footer}>{rows}</ListGroup>
}

// ── If you're not safe right now ─────────────────────────────────────────────

function CrisisLines() {
  const { c } = usePrefs()
  return (
    <View style={{ marginTop: 40 }}>
      <View accessibilityRole="header" style={{ marginLeft: 16, marginBottom: 4 }}>
        <T size={16} weight={700}>If you’re not safe right now</T>
      </View>
      <T size={14} tone="muted" style={{ marginHorizontal: 16, marginBottom: 10 }}>You don’t have to manage this on your own. These are free and confidential.</T>
      <ListGroup footer="These numbers are for the UK. Elsewhere, call your local emergency number.">
        {CRISIS_LINES.map(l => {
          const inner = (
            <>
              <View style={{ flex: 1 }}>
                <T weight={600}>{l.name}</T>
                <T size={14} tone="muted" style={{ marginTop: 2 }}>{l.detail}</T>
              </View>
              {l.href ? <ChevronIcon color={c.fgFaint} size={16} /> : null}
            </>
          )
          const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 }
          return l.href ? (
            <Pressable key={l.name} onPress={() => void Linking.openURL(l.href!)} accessibilityRole="link" accessibilityLabel={`${l.name}. ${l.detail}`}
              style={({ pressed }) => ({ ...row, backgroundColor: pressed ? c.accentSoft : 'transparent' })}>
              {inner}
            </Pressable>
          ) : <View key={l.name} style={row}>{inner}</View>
        })}
      </ListGroup>
    </View>
  )
}
