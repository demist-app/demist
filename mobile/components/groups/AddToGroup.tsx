// "Add to a group" on a lecture's notes: pick the group, see exactly what will
// be shared, leave anything out, add. As web/components/AddToGroup.tsx.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { router } from 'expo-router'
import { capture } from '../../lib/analytics'
import { groupAction, groupRead } from '../../lib/groups'
import { groupError, heldOn, type GroupCard } from '../../lib/shared/groupRules'
import type { NotesSection } from '../../lib/shared/lectureNotes'
import { Button, ListGroup, ListRow, T } from '../ui'
import { Sheet, Tick, Waiting } from '../bits'
import { Pick, Said, ShareRules } from './parts'

interface Preview {
  version: string; agreed: boolean; sections: NotesSection[]; reminders: string[]; words: number; title: string
  suggested: string | null; already: boolean; lectures: { id: string; title: string; heldAt: string }[]
}

export function AddToGroup({ sessionId, only, onClose }: { sessionId: string; only?: string; onClose: () => void }) {
  const [groups, setGroups] = useState<GroupCard[] | null>(null)
  const [group, setGroup] = useState<GroupCard | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [lectureId, setLectureId] = useState('')
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [added, setAdded] = useState<string | null>(null)

  const choose = async (g: GroupCard) => {
    setGroup(g); setPreview(null); setError(''); setHidden(new Set())
    const { data, error: e } = await groupAction<Preview>('preview', { groupId: g.id, sessionId })
    if (!data) { setError(groupError(e ?? '')); return }
    setPreview(data); setLectureId(data.suggested ?? ''); setAgree(data.agreed)
  }
  useEffect(() => {
    let gone = false
    void groupRead<{ groups: GroupCard[] }>('').then(({ data, error: e }) => {
      if (gone) return
      if (!data) { setError(groupError(e ?? '')); return }
      setGroups(data.groups)
      const one = only ? data.groups.find(g => g.id === only) : data.groups.length === 1 ? data.groups[0] : undefined
      if (one) void choose(one)
    })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, only])

  const flip = (k: string) => setHidden(h => { const n = new Set(h); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const add = async () => {
    if (!group || !preview || busy) return
    setBusy(true); setError('')
    const { data, error: e } = await groupAction<{ id: string }>('contribute', { groupId: group.id, sessionId, lectureId: lectureId || null, hide: [...hidden], version: preview.version, agree })
    setBusy(false)
    if (data) { capture('group_notes_added_ios', { hidden: hidden.size }); setAdded(data.id) } else setError(groupError(e ?? ''))
  }
  const row = (k: string, text: string) => (
    <View key={k} style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
      <Tick on={!hidden.has(k)} label={text} onPress={() => flip(k)} />
      <T tone={hidden.has(k) ? 'faint' : 'fg'} style={{ flex: 1, paddingTop: 11, paddingBottom: 6, textDecorationLine: hidden.has(k) ? 'line-through' : 'none' }}>{text}</T>
    </View>
  )

  return (
    <Sheet title={added ? 'Added' : group ? `Add to ${group.name}` : 'Add to a group'} onClose={onClose}
      footer={!added && group && preview ? <><Said bad>{error}</Said><Button label="Add to the group" loading={busy} disabled={!agree} onPress={() => void add()} /></> : undefined}>
      {added && group ? (
        <>
          <T>Your group can read these notes now. You can take them back from the class notes at any time.</T>
          <Button label="See the class notes" onPress={() => { onClose(); router.push({ pathname: '/class/[id]', params: { id: added } }) }} style={{ marginTop: 8 }} />
        </>
      ) : !group ? (
        <>
          <Said bad>{error}</Said>
          {!groups ? (error ? null : <Waiting />) : groups.length === 0 ? (
            <>
              <T>You are not in a group yet. Start one for this module, then come back to add these notes.</T>
              <Button label="Go to Groups" onPress={() => { onClose(); router.navigate('/groups') }} style={{ marginTop: 8 }} />
            </>
          ) : <ListGroup>{groups.map(g => <ListRow key={g.id} title={g.name} sub={`${g.members} ${g.members === 1 ? 'person' : 'people'}`} onPress={() => void choose(g)} />)}</ListGroup>}
        </>
      ) : !preview ? (error ? <Said bad>{error}</Said> : <Waiting />) : (
        <>
          <T size={13} weight={600} tone="muted" style={{ marginLeft: 4 }}>Which lecture is this?</T>
          <Pick value={lectureId} onChange={setLectureId} options={[{ value: '', label: 'A new one', sub: preview.title }, ...preview.lectures.slice(0, 20).map(l => ({ value: l.id, label: l.title, sub: heldOn(l.heldAt) }))]} />
          {preview.suggested && lectureId === preview.suggested ? (
            <T size={13} tone="muted" style={{ marginLeft: 4 }}>{preview.already ? 'You have already added this lecture. Adding again replaces it.' : 'This looks like the same lecture as yours, so your notes will be combined.'}</T>
          ) : null}
          <View style={{ marginTop: 8 }}>
            <T weight={600} accessibilityRole="header">What your group will see</T>
            <T size={14} tone="muted">Untick anything you want to leave out.{preview.words ? ` ${preview.words === 1 ? 'The word explained in this lecture is' : `The ${preview.words} words explained in this lecture are`} added too.` : ''}</T>
          </View>
          {preview.sections.map((s, i) => (
            <View key={i}>
              {s.heading ? <T weight={600} accessibilityRole="header">{s.heading}</T> : null}
              {s.points.map((p, j) => row(`${i}.${j}`, p))}
            </View>
          ))}
          {preview.reminders.length ? <View><T weight={600} accessibilityRole="header">Dates and reminders</T>{preview.reminders.map((r, i) => row(`r.${i}`, r))}</View> : null}
          {!preview.agreed ? <ShareRules checked={agree} onChange={setAgree} /> : null}
        </>
      )}
    </Sheet>
  )
}
