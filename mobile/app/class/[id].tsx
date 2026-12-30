// Class notes: everyone's notes from one lecture as one page. Always readable:
// before the notes are combined, or if that fails, each person's points are
// shown in turn. As web/app/(app)/groups/[id]/[lecture].
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Share, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { supabase } from '../../lib/supabase'
import { usePrefs } from '../../lib/prefs'
import { useAccount } from '../../lib/account'
import { capture, reportWriteFailure } from '../../lib/analytics'
import { seePro } from '../../lib/studyTools'
import { FINAL, groupAction, groupRead } from '../../lib/groups'
import { groupError, heldOn, POINT_MAX, sheetText, type SectionAsk, type SheetView } from '../../lib/shared/groupRules'
import { collidesWith } from '../../lib/shared/termSimilarity'
import { radius } from '../../lib/theme'
import { Button, Card, ListGroup, ListRow, ReadAloud, Screen, SectionLabel, T, Title } from '../../components/ui'
import { Link, Making, Problem, Sheet, Waiting } from '../../components/bits'
import { Back, Field, Report, Said, ShareRules } from '../../components/groups/parts'

// Two questions can end up in one part when notes are combined again: the
// first shows there, the other below.
const shownAsk = (v: SheetView, a: SectionAsk) => a.section !== null && v.asks?.find(x => x.section === a.section) === a

export default function ClassNotes() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { c } = usePrefs()
  const { session } = useAccount()
  const [v, setV] = useState<SheetView | null>(null)
  const [error, setError] = useState('')
  const [combining, setCombining] = useState<'no' | 'yes' | 'failed'>('no')
  const [msg, setMsg] = useState('')
  const [open, setOpen] = useState<'report' | 'rename' | null>(null)
  const [title, setTitle] = useState('')
  const started = useRef(false)
  const viewed = useRef(false)

  const load = useCallback(async () => {
    const { data, error: e } = await groupRead<SheetView>(`lecture=${encodeURIComponent(id)}`)
    if (data) { setV(data); setTitle(data.title); setError('') } else setError(e ?? 'failed')
    return data
  }, [id])
  useEffect(() => {
    let gone = false
    void (async () => {
      let data = await load()
      if (data && !viewed.current) { viewed.current = true; capture('class_sheet_viewed', { people: data.people, contributed: !!data.mine, locked: data.locked, platform: 'ios' }) }
      if (gone || !data?.stale || data.locked || started.current) return
      started.current = true
      setCombining('yes')
      // Someone else may already be combining: wait for theirs instead.
      for (let i = 0; i < 8 && !gone; i++) {
        const { data: r, error: e } = await supabase.functions.invoke('class-sheet', { body: { lecture_id: id } })
        if (e || (r && !r.ok && r.reason !== 'building')) break
        if (r?.ok) { data = await load(); break }
        await new Promise(res => setTimeout(res, 5000))
      }
      if (!gone) setCombining(data?.stale ? 'failed' : 'no')
      started.current = false
    })()
    return () => { gone = true }
  }, [load, id])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 5000); return () => clearTimeout(t) }, [msg])

  if (!v) return (
    <Screen edges={['top', 'bottom']}>
      <Back label="Group" />
      {error ? <Problem text={groupError(error)} retry={FINAL.includes(error) ? undefined : () => void load()} /> : <Waiting />}
    </Screen>
  )

  // Into the student's own glossary, so they come up in flashcards. Words
  // they already have are left alone.
  const saveWords = async () => {
    const uid = session?.user.id
    if (!uid) return
    const { data: have, error: e } = await supabase.from('terms').select('term').eq('user_id', uid)
    if (e) { setMsg('Could not read your glossary. Try again.'); return }
    const mine = (have ?? []).map(t => t.term as string)
    const fresh = v.words.filter(w => !collidesWith(w.term, mine))
    if (!fresh.length) { setMsg('You already have all of these words.'); return }
    const { error: w } = await supabase.from('terms').insert(fresh.map(x => ({ user_id: uid, term: x.term, definition: x.definition, subject: v.groupName })))
    if (reportWriteFailure('class_sheet.words', w)) { setMsg('Could not add the words. Try again.'); return }
    capture('class_sheet_words_added', { words: fresh.length, platform: 'ios' })
    setMsg(`Added ${fresh.length} word${fresh.length === 1 ? '' : 's'} to your glossary.`)
  }
  const send = async () => {
    try { const r = await Share.share({ message: sheetText(v), title: v.title }); if (r.action === Share.sharedAction) capture('class_sheet_copied', { platform: 'ios' }) } catch { /* closed */ }
  }
  const alone = v.people + v.blocked === 1
  const withdraw = () => Alert.alert('Take your notes back?', `Your notes leave this page straight away. ${alone ? 'You are the only one who added notes, so the lecture will go from the group.' : 'Notes from everyone else stay.'} Your own copy is not touched.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Take my notes back', style: 'destructive', onPress: async () => {
      const { error: e } = await groupAction('withdraw', { lectureId: v.id })
      if (e) setMsg(groupError(e)); else if (alone) router.back(); else { await load(); setMsg('Your notes are gone from this page.') }
    } }])
  const rename = async () => {
    const { error: e } = await groupAction('rename_lecture', { lectureId: v.id, title })
    setOpen(null)
    if (e) setMsg(groupError(e)); else void load()
  }
  const more = (ask: SectionAsk | null, key: string | null, k: string) => <AskMore key={k} v={v} sectionKey={key} ask={ask} reload={load} say={setMsg} />
  const loose = (v.asks ?? []).filter(a => !shownAsk(v, a) && a.points.length > 0)
  const names = v.names.length ? `: ${v.names.join(', ')}${v.names.length < v.people ? ' and classmates' : ''}` : ''

  return (
    <Screen edges={['top', 'bottom']}>
      <Back label={v.groupName} />
      <Title sub={`${heldOn(v.heldAt)} · from ${v.people === 1 ? 'one person’s' : `${v.people} people’s`} notes${names}`}>{v.title}</Title>
      {v.locked ? (
        <Card style={{ padding: 20, gap: 8 }}>
          <T size={17} weight={700}>These notes are from earlier in the term</T>
          <T tone="muted">Free shows recent class notes. Pro keeps the whole term, for this and all your own lectures.</T>
          <Button label="See Pro" onPress={() => seePro('class_sheet_locked')} style={{ marginTop: 6 }} />
        </Card>
      ) : (
        <>
          {v.sections.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 20, marginTop: -10, marginHorizontal: 4 }}>
              <ReadAloud text={sheetText(v)} label="Read these notes aloud" />
              <Link label="Send or copy" onPress={() => void send()} />
            </View>
          ) : null}
          <Said>{error ? groupError(error) : msg}</Said>
          {combining !== 'no' ? <Making busy={combining === 'yes'} text={combining === 'yes' ? 'Combining everyone’s notes. You can start reading.' : 'The notes could not be combined just now, so each person’s are shown in turn.'} /> : null}
          {v.blocked ? <T size={14} tone="muted" style={{ marginVertical: 8, marginHorizontal: 4 }}>Notes from {v.blocked === 1 ? 'someone' : `${v.blocked} people`} you blocked are left out.</T> : null}

          {v.reminders.length ? (
            <View style={{ marginTop: 10, padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: c.accentBorder, backgroundColor: c.accentSoft, gap: 8 }}>
              <T size={13} weight={600} tone="accent" accessibilityRole="header">Dates and reminders, in the lecturer’s words</T>
              {v.reminders.map((r, i) => <Dot key={i}><T size={16} selectable>{r}</T></Dot>)}
            </View>
          ) : null}

          {v.sections.length ? (
            <Card style={{ padding: 20, marginTop: 14, gap: 24 }}>
              {v.sections.map((s, i) => (
                <View key={i} style={{ gap: 10 }}>
                  {s.heading ? <T size={20} weight={700} accessibilityRole="header" style={{ letterSpacing: -0.3 }}>{s.heading}</T> : null}
                  {s.points.map((p, j) => (
                    <Dot key={j}>
                      <T size={16} selectable>{p.text}</T>
                      {v.people > 1 && p.by.length > 1 ? <T size={13} tone="muted">in {p.by.length} of {v.people} notes</T> : null}
                      {p.also.map((a, k) => <T key={k} tone="muted" selectable style={{ marginTop: 4 }}>Also: {a}</T>)}
                      {p.conflict.length ? (
                        <View style={{ marginTop: 6, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface2 }}>
                          <T size={14}><T size={14} weight={700}>Check this.</T> Someone else wrote: {p.conflict.join(' / ')}</T>
                        </View>
                      ) : null}
                    </Dot>
                  ))}
                  {v.asks ? more(v.asks.find(a => a.section === i) ?? null, v.keys[i] || null, `s${i}`) : null}
                </View>
              ))}
            </Card>
          ) : null}

          {loose.length ? <><SectionLabel>Added by classmates</SectionLabel><Card>{loose.map(a => more(a, null, a.id))}</Card></> : null}

          {v.words.length ? (
            <>
              <SectionLabel>Words from this lecture ({v.words.length})</SectionLabel>
              <ListGroup>
                {v.words.map(w => <View key={w.term} style={{ paddingHorizontal: 16, paddingVertical: 12 }}><T size={16} weight={600}>{w.term}</T><T tone="muted" style={{ marginTop: 2 }}>{w.definition}</T></View>)}
              </ListGroup>
              <Link label="Add these to my glossary" onPress={() => void saveWords()} />
            </>
          ) : null}
          <T size={13} tone="muted" style={{ marginTop: 16, marginHorizontal: 4 }}>Made from students’ own notes, so more than one person can be wrong about the same thing. Check anything important against your course materials.</T>
        </>
      )}
      <ListGroup style={{ marginTop: 20 }}>
        {v.mine ? <ListRow title="Rename this lecture" onPress={() => setOpen('rename')} chevron={false} /> : null}
        {v.mine ? <ListRow title="Take my notes back" onPress={withdraw} chevron={false} /> : null}
        <ListRow title="Report a problem" onPress={() => setOpen('report')} chevron={false} />
      </ListGroup>
      {open === 'report' ? <Report groupId={v.groupId} lectureId={v.id} onClose={() => setOpen(null)} /> : null}
      {open === 'rename' ? (
        <Sheet title="Rename this lecture" onClose={() => setOpen(null)}>
          <Field label="Lecture name" value={title} onChangeText={setTitle} maxLength={200} autoFocus />
          <Button label="Save" disabled={!title.trim()} onPress={() => void rename()} />
        </Sheet>
      ) : null}
    </Screen>
  )
}

function Dot({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', gap: 10 }}><T size={16} tone="accent">•</T><View style={{ flex: 1 }}>{children}</View></View>
}

/** Under one part of the class notes, or on its own when that part has gone. As web/components/GroupAsks.tsx. */
function AskMore({ v, sectionKey, ask, reload, say }: { v: SheetView; sectionKey: string | null; ask: SectionAsk | null; reload: () => Promise<unknown>; say: (m: string) => void }) {
  const { c } = usePrefs()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [agree, setAgree] = useState(v.agreed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = async (action: string, body: Record<string, unknown>, then: string) => {
    if (busy) return
    setBusy(true)
    const { error: e } = await groupAction(action, body)
    if (e) say(groupError(e)); else { await reload(); say(then) }
    setBusy(false)
  }
  const add = async () => {
    if (busy || !ask) return
    setBusy(true); setError('')
    const { error: e } = await groupAction('add_point', { requestId: ask.id, text, agree })
    setBusy(false)
    if (e) { setError(groupError(e)); return }
    setOpen(false); setText(''); await reload(); say('Added.')
  }
  if (!ask) return sectionKey ? <Link label="I missed this bit" disabled={busy} onPress={() => void act('ask_more', { lectureId: v.id, key: sectionKey }, 'Asked. Your group will see it here.')} /> : null
  const canRemove = v.owner || (ask.mine && !ask.points.some(p => !p.mine))
  return (
    <View style={{ borderRadius: radius.md, borderWidth: 1, borderColor: c.accentBorder, backgroundColor: c.accentSoft, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 }}>
      <T weight={600} tone="accent">Can anyone add more on this?</T>
      {ask.points.map(p => (
        <View key={p.id} style={{ marginTop: 8 }}>
          <T size={16} selectable>{p.text}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <T size={13} tone="muted">added by {p.mine ? 'you' : p.by ?? 'a classmate'}</T>
            {p.mine || v.owner ? <Link disabled={busy} label={p.mine ? 'Take back' : 'Remove'} onPress={() => void act('remove_point', { pointId: p.id }, 'Taken off.')} /> : null}
          </View>
        </View>
      ))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 22 }}>
        <Link label="Add a point" onPress={() => { setError(''); setAgree(v.agreed); setOpen(true) }} />
        {canRemove ? <Link disabled={busy} label={ask.mine ? 'I have what I need' : 'Remove'} onPress={() => void act('remove_ask', { requestId: ask.id }, 'Question taken off.')} /> : null}
      </View>
      {open ? (
        <Sheet title="Add a point" onClose={() => setOpen(false)}>
          <Field label="What you have on this" tall value={text} onChangeText={setText} maxLength={POINT_MAX} autoFocus hint="Everyone in the group can read it. You can take it back at any time." />
          {!v.agreed ? <ShareRules checked={agree} onChange={setAgree} /> : null}
          <Said bad>{error}</Said>
          <Button label="Add" loading={busy} disabled={!agree || text.trim().length < 3} onPress={() => void add()} />
        </Sheet>
      ) : null}
    </View>
  )
}
