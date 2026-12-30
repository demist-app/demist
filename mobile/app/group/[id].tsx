// One group: its lectures, what people are looking for, the invite, and the
// people in it. As web/app/(app)/groups/[id].
import { useCallback, useEffect, useState } from 'react'
import { Alert, Share, View } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { supabase } from '../../lib/supabase'
import { capture } from '../../lib/analytics'
import { seePro } from '../../lib/studyTools'
import { blockedPeople, FINAL, groupAction, groupRead, setBlocked } from '../../lib/groups'
import { groupError, heldOn, inviteText, inviteUrl, SHOWN_NAME_MAX, TYPED_MAX, type GroupView, type LectureAsk } from '../../lib/shared/groupRules'
import { localDate } from '../../lib/shared/deadlines'
import { lectureTitle } from '../../lib/format'
import { Button, Card, ListGroup, ListRow, Screen, SectionLabel, T, Title } from '../../components/ui'
import { Link, Problem, Sheet, Waiting } from '../../components/bits'
import { DateField } from '../../components/DateField'
import { AddToGroup } from '../../components/groups/AddToGroup'
import { Back, Field, Pick, Report, Said, ShareRules } from '../../components/groups/parts'

type Act = (action: string, body: Record<string, unknown>, then: string) => Promise<boolean>
const heldDay = (d: string) => heldOn(`${d}T12:00:00Z`)
const openClass = (id: string) => router.push({ pathname: '/class/[id]', params: { id } })

export default function Group() {
  const { id, invite: fresh } = useLocalSearchParams<{ id: string; invite?: string }>()
  const [g, setG] = useState<GroupView | null>(null)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState<'people' | 'type' | 'ask' | 'report' | null>(null)
  const [answering, setAnswering] = useState<LectureAsk | null>(null)   // whose "add my notes" is open
  const [typingFor, setTypingFor] = useState<LectureAsk | null>(null)
  const [adding, setAdding] = useState<string | null>(null)             // one of their own lectures, for this group

  const load = useCallback(async () => {
    const { data, error: e } = await groupRead<GroupView>(`group=${encodeURIComponent(id)}`)
    if (data) { setG(data); setError('') } else setError(e ?? 'failed')
  }, [id])
  useFocusEffect(useCallback(() => { void load() }, [load]))
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 5000); return () => clearTimeout(t) }, [msg])

  // iOS will not open a sheet while another is still closing: the second is
  // simply never shown.
  const swap = (next: () => void) => { setOpen(null); setAnswering(null); setTimeout(next, 600) }

  const act: Act = async (action, body, then) => {
    const { error: e } = await groupAction(action, { groupId: id, ...body })
    if (e) { setMsg(groupError(e)); return false }
    await load(); setMsg(then); return true
  }
  const invite = async () => {
    if (!g) return
    capture('group_invite_copied', { members: g.members.length, platform: 'ios' })
    try { await Share.share({ message: inviteText(g.name) + inviteUrl(g.inviteCode, g.refCode) }) } catch { /* closed */ }
  }
  const leave = () => {
    if (!g) return
    const go = async (keepNotes: boolean) => {
      const { error: e } = await groupAction('leave', { groupId: g.id, keepNotes })
      if (e) setMsg(groupError(e)); else router.dismissTo('/groups')
    }
    if (g.members.length === 1) {
      Alert.alert(`Leave ${g.name}?`, 'You are the only person here, so the group and the notes in it will be deleted. Your own lectures are not touched.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Leave and delete the group', style: 'destructive', onPress: () => void go(false) }])
    } else {
      Alert.alert(`Leave ${g.name}?`, 'You will not be able to read the group’s notes any more. What should happen to the notes you added?', [
        { text: 'Take my notes with me', style: 'destructive', onPress: () => void go(false) },
        { text: 'Let the group keep them', onPress: () => void go(true) },
        { text: 'Cancel', style: 'cancel' }])
    }
  }

  if (!g) return (
    <Screen edges={['top', 'bottom']}>
      <Back label="Groups" />
      {error ? <Problem text={groupError(error)} retry={FINAL.includes(error) ? undefined : () => void load()} /> : <Waiting />}
    </Screen>
  )
  return (
    <Screen edges={['top', 'bottom']}>
      <Back label="Groups" />
      <Title>{g.name}</Title>
      <View style={{ gap: 10, marginTop: -4 }}>
        {fresh && g.members.length === 1 ? <T tone="muted">Your group is ready. Send the invite to your course chat so people can join.</T> : null}
        <Button label="Invite classmates" onPress={() => void invite()} />
      </View>
      <Said>{error ? groupError(error) : msg}</Said>

      {g.asks?.length ? (
        <>
          <SectionLabel>Did anyone get this?</SectionLabel>
          <View style={{ gap: 10 }}>
            {g.asks.map(a => (
              <Card key={a.id} style={{ gap: 2 }}>
                <T size={16} weight={600}>{a.title}</T>
                <T size={14} tone="muted">{heldDay(a.heldOn)} · {a.answer ? 'Someone has added notes for it' : a.mine ? 'You asked for this' : `${a.by ?? 'A classmate'} is looking for it`}</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 22 }}>
                  {a.answer ? (
                    <>
                      <Link label="Read the notes" onPress={() => openClass(a.answer!.id)} />
                      <Link label="Not the one I meant" onPress={() => void act('not_this', { requestId: a.id }, 'Your question is open again.')} />
                    </>
                  ) : (
                    <>
                      {!a.mine ? <Link label="Add my notes" onPress={() => setAnswering(a)} /> : null}
                      {a.mine || g.owner ? <Link label={a.mine ? 'I have it now' : 'Remove'} onPress={() => void act('remove_ask', { requestId: a.id }, 'Taken off the list.')} /> : null}
                    </>
                  )}
                </View>
              </Card>
            ))}
          </View>
        </>
      ) : null}

      <SectionLabel>Lectures</SectionLabel>
      {g.lectures.length ? (
        <ListGroup footer={g.historyDays !== null && g.lectures.some(l => l.locked) ? `Free shows the last ${g.historyDays} days of class notes. Pro keeps the whole term.` : undefined}>
          {g.lectures.map(l => (
            <ListRow key={l.id} title={l.title} detail={l.locked ? 'Pro' : l.fresh ? 'New' : undefined}
              sub={`${heldOn(l.heldAt)} · notes from ${l.people} ${l.people === 1 ? 'person' : 'people'}${l.mine ? ', including you' : ''}`}
              onPress={() => (l.locked ? seePro('class_sheet_locked') : openClass(l.id))} />
          ))}
        </ListGroup>
      ) : (
        <Card style={{ padding: 20, gap: 6 }}>
          <T size={16} weight={600}>No notes here yet</T>
          <T tone="muted">After a lecture, open its notes, press “Save or share”, then “Add to a group”. If you missed one, send the invite to someone who went.</T>
        </Card>
      )}

      <ListGroup style={{ marginTop: 24 }}>
        <ListRow title="Type or paste notes" onPress={() => { setTypingFor(null); setOpen('type') }} />
        {g.asks && g.members.length > 1 ? <ListRow title="Ask for a lecture you missed" onPress={() => setOpen('ask')} /> : null}
        <ListRow title="People" detail={String(g.members.length)} onPress={() => setOpen('people')} />
      </ListGroup>
      <ListGroup style={{ marginTop: 16 }}>
        <ListRow title="Report a problem" onPress={() => setOpen('report')} chevron={false} />
        <ListRow title="Leave group" tone="danger" onPress={leave} chevron={false} />
      </ListGroup>

      {open === 'people' ? <People g={g} act={act} reload={load} onClose={() => setOpen(null)} onReport={() => swap(() => setOpen('report'))} /> : null}
      {open === 'ask' ? <AskForLecture g={g} onClose={() => setOpen(null)} onAsked={() => { setOpen(null); void load(); setMsg('Asked. Your group will see it here.') }} /> : null}
      {open === 'type' ? <TypeNotes g={g} ask={typingFor} onClose={() => setOpen(null)} onAdded={lid => { setOpen(null); openClass(lid) }} /> : null}
      {open === 'report' ? <Report groupId={g.id} onClose={() => setOpen(null)} /> : null}
      {answering ? <Answer ask={answering} onClose={() => setAnswering(null)} onPick={sid => swap(() => setAdding(sid))} onType={() => { setTypingFor(answering); swap(() => setOpen('type')) }} /> : null}
      {adding ? <AddToGroup sessionId={adding} only={g.id} onClose={() => { setAdding(null); void load() }} /> : null}
    </Screen>
  )
}

function People({ g, act, reload, onClose, onReport }: { g: GroupView; act: Act; reload: () => Promise<void>; onClose: () => void; onReport: () => void }) {
  const [name, setName] = useState(g.shownName ?? '')
  const [groupName, setGroupName] = useState(g.name)
  const [blocked, setList] = useState<string[]>([])
  useEffect(() => { void blockedPeople().then(setList) }, [])
  const block = (m: GroupView['members'][number]) => {
    const who = m.name ?? 'this classmate'
    if (blocked.includes(m.id)) { void setBlocked(m.id, false).then(l => { setList(l); void reload() }); return }
    Alert.alert(`Block ${who}?`, 'You will not see their notes or questions on this phone. They are not told. If something is wrong, please report it too, so a person at Demist can look.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: () => { capture('group_member_blocked', { platform: 'ios' }); void setBlocked(m.id, true).then(l => { setList(l); void reload() }) } }])
  }
  const remove = (m: GroupView['members'][number]) => Alert.alert(`Remove ${m.name ?? 'this classmate'}?`, 'They and their notes leave the group, and the invite link changes so they cannot come back with it.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => void act('remove', { memberId: m.id }, 'Removed, and the invite link was changed.') }])
  return (
    <Sheet title="People" onClose={onClose}>
      <ListGroup>
        {g.members.map(m => (
          <View key={m.id} style={{ paddingHorizontal: 16, paddingVertical: 8 }}>
            <T weight={500} style={{ paddingTop: 6, paddingBottom: m.me ? 6 : 0 }}>{m.name ?? 'A classmate'}{m.me ? ' (you)' : ''}{m.owner ? ' · runs the group' : ''}{blocked.includes(m.id) ? ' · blocked' : ''}</T>
            {!m.me ? (
              <View style={{ flexDirection: 'row', gap: 22 }}>
                <Link label={blocked.includes(m.id) ? 'Unblock' : 'Block'} accessibilityLabel={`${blocked.includes(m.id) ? 'Unblock' : 'Block'} ${m.name ?? 'a classmate'}`} onPress={() => block(m)} />
                {g.owner ? <Link tone="danger" label="Remove" accessibilityLabel={`Remove ${m.name ?? 'a classmate'}`} onPress={() => remove(m)} /> : null}
              </View>
            ) : null}
          </View>
        ))}
      </ListGroup>
      <Link label="Report a problem" onPress={onReport} />
      <Field label="Your name here" value={name} onChangeText={setName} maxLength={SHOWN_NAME_MAX} placeholder="A classmate" />
      <Button kind="secondary" label="Save my name" disabled={name.trim() === (g.shownName ?? '')} onPress={() => void act('set_name', { shownName: name }, 'Name saved.').then(ok => { if (ok) onClose() })} />
      {g.owner ? (
        <>
          <Field label="Group name" value={groupName} onChangeText={setGroupName} maxLength={80} />
          <Button kind="secondary" label="Save group name" disabled={!groupName.trim() || groupName.trim() === g.name} onPress={() => void act('rename', { name: groupName }, 'Group renamed.').then(ok => { if (ok) onClose() })} />
          <Link label="Change the invite link" onPress={() => void act('reset_link', {}, 'The old invite link no longer works.').then(ok => { if (ok) onClose() })} />
        </>
      ) : null}
    </Sheet>
  )
}

function AskForLecture({ g, onClose, onAsked }: { g: GroupView; onClose: () => void; onAsked: () => void }) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(() => localDate(new Date()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const here = g.lectures.filter(l => localDate(new Date(l.heldAt)) === date)
  const ask = async () => {
    if (busy) return
    if (date > localDate(new Date())) { setError('Choose a day that has already been.'); return }
    setBusy(true); setError('')
    const { error: e } = await groupAction('ask_lecture', { groupId: g.id, title, date })
    setBusy(false)
    if (e) setError(groupError(e)); else onAsked()
  }
  return (
    <Sheet title="Ask for a lecture" onClose={onClose}>
      <T tone="muted">Your group will see that you are looking for this lecture, and can add their notes for it.</T>
      <Field label="Which lecture" value={title} onChangeText={setTitle} maxLength={200} placeholder="The one on memory" autoFocus />
      <DateField label="Date" value={date} onChange={setDate} />
      {here.length ? <View><T size={14} tone="muted">Already here from that day:</T>{here.map(l => <Link key={l.id} label={l.title} onPress={() => { onClose(); openClass(l.id) }} />)}</View> : null}
      <Said bad>{error}</Said>
      <Button label="Ask the group" loading={busy} disabled={!title.trim()} onPress={() => void ask()} />
    </Sheet>
  )
}

interface Own { id: string; name: string | null; subject: string | null; started_at: string }
/** Someone has it: one of their Demist lectures from around that day, or typed. */
function Answer({ ask, onClose, onPick, onType }: { ask: LectureAsk; onClose: () => void; onPick: (sessionId: string) => void; onType: () => void }) {
  const [own, setOwn] = useState<Own[] | null | 'failed'>(null)
  useEffect(() => {
    let gone = false
    const at = Date.parse(`${ask.heldOn}T12:00:00Z`)
    void supabase.from('sessions').select('id, name, subject, started_at').not('summary', 'is', null)
      .gte('started_at', new Date(at - 36 * 3_600_000).toISOString()).lte('started_at', new Date(at + 36 * 3_600_000).toISOString()).order('started_at').limit(20)
      .then(({ data, error }) => { if (!gone) setOwn(error ? 'failed' : (data ?? []) as Own[]) })
    return () => { gone = true }
  }, [ask.heldOn])
  return (
    <Sheet title="Add your notes" onClose={onClose}>
      <T tone="muted">For {ask.title}, {heldDay(ask.heldOn)}.</T>
      {own === null ? <Waiting /> : (
        <>
          {own === 'failed' ? <Said bad>Your own lectures could not be loaded. You can still type or paste notes.</Said> : null}
          <ListGroup>
            {(own === 'failed' ? [] : own).map(o => <ListRow key={o.id} title={lectureTitle(o)} sub={heldOn(o.started_at)} onPress={() => onPick(o.id)} />)}
            <ListRow title="Type or paste notes" onPress={onType} />
          </ListGroup>
        </>
      )}
    </Sheet>
  )
}

function TypeNotes({ g, ask, onClose, onAdded }: { g: GroupView; ask: LectureAsk | null; onClose: () => void; onAdded: (lectureId: string) => void }) {
  const [text, setText] = useState('')
  const [title, setTitle] = useState(ask?.title ?? '')
  const [date, setDate] = useState(() => ask?.heldOn ?? localDate(new Date()))
  const [lectureId, setLectureId] = useState('')
  const [agree, setAgree] = useState(g.agreed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const add = async () => {
    if (busy) return
    setBusy(true); setError('')
    const { data, error: e } = await groupAction<{ id: string }>('type', { groupId: g.id, text, title, date, lectureId: lectureId || null, requestId: ask?.id ?? null, agree })
    setBusy(false)
    if (data) onAdded(data.id); else setError(groupError(e ?? ''))
  }
  return (
    <Sheet title="Type or paste notes" onClose={onClose}
      footer={<><Said bad>{error}</Said><Button label="Add to the group" loading={busy} disabled={text.trim().length < 3 || !agree || (!lectureId && !title.trim())} onPress={() => void add()} /></>}>
      <Field label="Your notes" tall value={text} onChangeText={setText} maxLength={TYPED_MAX} placeholder="One idea per line works best" />
      {g.lectures.length ? (
        <>
          <T size={13} weight={600} tone="muted" style={{ marginLeft: 4 }}>Which lecture</T>
          <Pick value={lectureId} onChange={setLectureId} options={[{ value: '', label: 'A lecture that is not here yet' }, ...g.lectures.slice(0, 20).map(l => ({ value: l.id, label: l.title, sub: heldOn(l.heldAt) }))]} />
        </>
      ) : null}
      {!lectureId ? (
        <>
          <Field label="Lecture name" value={title} onChangeText={setTitle} maxLength={200} placeholder="Week 4: memory" />
          <DateField label="Date" value={date} onChange={setDate} />
        </>
      ) : g.lectures.find(l => l.id === lectureId)?.mine ? <T size={14} tone="muted">You have already added notes to this lecture. These will replace them.</T> : null}
      {!g.agreed ? <ShareRules checked={agree} onChange={setAgree} /> : null}
    </Sheet>
  )
}
