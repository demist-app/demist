// Every study group you are in, one row per module. As web/app/(app)/groups.
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { capture } from '../../lib/analytics'
import { FINAL, groupAction, groupRead } from '../../lib/groups'
import { groupError, GROUP_NAME_MAX, inviteFrom, SHOWN_NAME_MAX, type GroupCard } from '../../lib/shared/groupRules'
import { Button, Card, ListGroup, ListRow, ProfileButton, Screen, T, Title } from '../../components/ui'
import { Problem, Sheet, Waiting } from '../../components/bits'
import { Field, RulesLink, Said } from '../../components/groups/parts'

const NAME_HINT = 'A first name or nickname. Leave it empty and you show up as “A classmate”.'

export default function Groups() {
  // demist://groups?code=... opens straight on the invite.
  const { code } = useLocalSearchParams<{ code?: string }>()
  const [groups, setGroups] = useState<GroupCard[] | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<'start' | 'join' | null>(null)

  const load = useCallback(async () => {
    const { data, error: e } = await groupRead<{ groups: GroupCard[] }>('')
    if (data) { setGroups(data.groups); setError('') } else setError(e ?? 'failed')
  }, [])
  useFocusEffect(useCallback(() => { void load() }, [load]))
  useEffect(() => { capture('groups_viewed', { platform: 'ios' }) }, [])
  useEffect(() => { if (code) setOpen('join') }, [code])

  const go = (id: string, invite?: boolean) => { setOpen(null); router.setParams({ code: undefined }); router.push({ pathname: '/group/[id]', params: invite ? { id, invite: '1' } : { id } }) }
  return (
    <Screen inTabs>
      <Title right={<ProfileButton />} sub="Share lecture notes with people on your course.">Groups</Title>
      {error && !groups ? <Problem text={groupError(error)} retry={FINAL.includes(error) ? undefined : () => void load()} /> : !groups ? <Waiting /> : (
        <>
          {groups.length ? (
            <ListGroup>
              {groups.map(g => (
                <ListRow key={g.id} title={g.name} detail={g.fresh ? `${g.fresh} new` : undefined}
                  sub={`${g.members} ${g.members === 1 ? 'person' : 'people'} · ${g.lectures} lecture${g.lectures === 1 ? '' : 's'}${g.latest ? ` · latest: ${g.latest}` : ''}`}
                  onPress={() => go(g.id)} />
              ))}
            </ListGroup>
          ) : (
            <Card style={{ padding: 20, gap: 8 }}>
              <T size={19} weight={700} accessibilityRole="header">Missed a lecture? Your group has it.</T>
              <T tone="muted">Start a group for a module and send the link to your course chat. When someone adds their notes, everyone in the group can read them. It works even if you are the only one using Demist.</T>
            </Card>
          )}
          <View style={{ gap: 10, marginTop: 20 }}>
            <Button label="Start a group" onPress={() => setOpen('start')} />
            <Button kind="secondary" label="Join with an invite" onPress={() => setOpen('join')} />
          </View>
        </>
      )}
      {open === 'start' ? <Start onClose={() => setOpen(null)} onDone={id => go(id, true)} /> : null}
      {open === 'join' ? <Join start={code ?? ''} onClose={() => { setOpen(null); router.setParams({ code: undefined }) }} onDone={id => go(id)} /> : null}
    </Screen>
  )
}

function Start({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [name, setName] = useState('')
  const [shown, setShown] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const start = async () => {
    if (busy || !name.trim()) return
    setBusy(true); setError('')
    const { data, error: e } = await groupAction<{ id: string }>('create', { name, shownName: shown })
    setBusy(false)
    if (data) onDone(data.id); else setError(groupError(e ?? ''))
  }
  return (
    <Sheet title="Start a group" onClose={onClose}>
      <Field label="Module name" value={name} onChangeText={setName} maxLength={GROUP_NAME_MAX} placeholder="Cognitive Psychology" autoFocus />
      <Field label="Your name in this group (optional)" hint={NAME_HINT} value={shown} onChangeText={setShown} maxLength={SHOWN_NAME_MAX} placeholder="A classmate" />
      <Said bad>{error}</Said>
      <Button label="Start the group" loading={busy} disabled={!name.trim()} onPress={() => void start()} />
      <RulesLink />
    </Sheet>
  )
}

function Join({ start, onClose, onDone }: { start: string; onClose: () => void; onDone: (id: string) => void }) {
  const [link, setLink] = useState(start)
  const [shown, setShown] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const join = async () => {
    if (busy) return
    const invite = inviteFrom(link)
    if (!invite) { setError('That does not look like a Demist invite. Copy the whole link your classmate sent and paste it here.'); return }
    setBusy(true); setError('')
    const { data, error: e } = await groupAction<{ id: string }>('join', { code: invite.code, shownName: shown })
    setBusy(false)
    if (data) onDone(data.id); else setError(groupError(e ?? ''))
  }
  return (
    <Sheet title="Join a group" onClose={onClose}>
      <T tone="muted">Paste the invite link a classmate sent you. Joining does not share anything of yours: you choose what to add.</T>
      <Field label="Invite link" value={link} onChangeText={setLink} placeholder="https://www.demist.app/g/…" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Field label="Your name in this group (optional)" hint={NAME_HINT} value={shown} onChangeText={setShown} maxLength={SHOWN_NAME_MAX} placeholder="A classmate" />
      <Said bad>{error}</Said>
      <Button label="Join the group" loading={busy} disabled={!link.trim()} onPress={() => void join()} />
      <RulesLink />
    </Sheet>
  )
}
