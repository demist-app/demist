// Questions and cards from a lecture's notes, as web/components/lecture/
// LectureQuiz.tsx. How the student did is kept in study_items.stats, which
// "Worth another look" also reads (lib/shared/weakSpots.ts).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { supabase } from '../../lib/supabase'
import { usePrefs } from '../../lib/prefs'
import { radius } from '../../lib/theme'
import { capture, reportWriteFailure } from '../../lib/analytics'
import { studyTool } from '../../lib/studyTools'
import { shuffled, type CardBody, type Item, type QuestionBody, type Trouble } from '../../lib/shared/studyToolRules'
import { Button, Card, haptic, Segmented, T } from '../ui'
import { Link, Making, Problem, TroubleNote, Waiting } from '../bits'

type Any = (Item<QuestionBody> & { kind: 'question' }) | (Item<CardBody> & { kind: 'card' })
type Mode = 'question' | 'card'
const SLOW = 'Reading your notes. This takes about 20 seconds.'

export function Quiz({ sessionId }: { sessionId: string }) {
  const [items, setItems] = useState<Any[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [mode, setMode] = useState<Mode>('question')
  // n makes going over the same questions again a new round.
  const [round, setRound] = useState<{ n: number; items: Any[] } | null>(null)
  const [unsaved, setUnsaved] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await supabase.from('study_items').select('id, kind, body, stats, created_at').eq('session_id', sessionId).in('kind', ['question', 'card']).order('created_at', { ascending: false }).limit(400)
    if (error) setFailed(true); else setItems((data ?? []) as unknown as Any[])
  }, [sessionId])
  useEffect(() => { void load() }, [load])

  if (failed) return <Problem text="Your quiz could not be loaded." retry={() => void load()} />
  if (!items) return <Waiting />

  const make = async (fresh: boolean) => {
    if (busy) return
    setBusy(true); setTrouble(null)
    const r = await studyTool<{ items: Any[] }>('quiz', { session_id: sessionId, fresh })
    setBusy(false)
    if (!r.ok) { setTrouble(r.trouble); return }
    capture('note_quiz_made', { again: fresh, questions: r.items.filter(i => i.kind === 'question').length, platform: 'ios' })
    setItems(r.items)
  }
  const answered = async (item: Any, right: boolean) => {
    // The round holds the item as it was when the round began.
    const was = items.find(i => i.id === item.id)?.stats ?? {}
    const stats = { seen: (was.seen ?? 0) + 1, right: (was.right ?? 0) + (right ? 1 : 0), last: right ? 'right' as const : 'wrong' as const }
    setItems(list => (list ?? []).map(i => (i.id === item.id ? { ...i, stats } as Any : i)))
    const { error } = await supabase.from('study_items').update({ stats }).eq('id', item.id)
    if (reportWriteFailure('study.quiz_stats', error)) setUnsaved(true)
  }

  if (!items.length) {
    return (
      <Card style={{ marginTop: 20, padding: 20 }}>
        <T size={17} weight={700} accessibilityRole="header">Check what you remember</T>
        <T tone="muted" style={{ marginTop: 6 }}>About 8 questions and 10 cards from this lecture’s notes. Nobody sees how you do but you.</T>
        <Button label={busy ? 'Making them…' : 'Make a quiz'} onPress={() => void make(false)} loading={busy} style={{ marginTop: 14, minHeight: 48 }} />
        <Making text={busy ? SLOW : ''} />
        <TroubleNote trouble={trouble} source="study_quiz" retry={trouble?.reason === 'no_notes' ? undefined : () => void make(false)} />
      </Card>
    )
  }
  if (round) return <Round key={round.n} items={round.items} unsaved={unsaved} onAnswer={(i, r) => void answered(i, r)} onAgain={again => setRound({ n: round.n + 1, items: again })} onDone={() => setRound(null)} />

  const kind = items.filter(i => i.kind === mode)
  const latest = kind.filter(i => i.body.set === kind[0].body.set).reverse()
  // From every set, not only the newest one.
  const missed = kind.filter(i => i.stats?.last === 'wrong')
  const begin = (list: Any[], what: string) => { capture('note_quiz_started', { mode, what, count: list.length, platform: 'ios' }); setUnsaved(false); setRound({ n: 0, items: list }) }
  const noun = mode === 'question' ? 'question' : 'card'

  return (
    <View style={{ marginTop: 20 }}>
      <Segmented<Mode> value={mode} onChange={setMode} options={[{ value: 'question', label: 'Questions' }, { value: 'card', label: 'Cards' }]} />
      <Card style={{ marginTop: 14, padding: 20 }}>
        {latest.length ? (
          <>
            <T size={17} weight={700} accessibilityRole="header">{latest.length} {noun}{latest.length === 1 ? '' : 's'} from your notes</T>
            <T tone="muted" style={{ marginTop: 6 }}>{mode === 'question' ? 'One at a time, with the note each one came from.' : 'Try to say the answer before you look.'} Stop whenever you like.</T>
            <Button label="Start" onPress={() => begin(latest, 'all')} style={{ marginTop: 14, minHeight: 48 }} />
            {missed.length > 0 ? <Button kind="secondary" label={`Go over ${missed.length === 1 ? 'the one' : `the ${missed.length}`} you were not sure of`} onPress={() => begin(missed, 'missed')} style={{ marginTop: 10, minHeight: 48 }} /> : null}
          </>
        ) : <T>There are no {noun}s for this lecture yet.</T>}
      </Card>
      <View style={{ marginTop: 6 }}>
        <Link label={busy ? 'Making new ones…' : 'Make new questions'} disabled={busy} onPress={() => void make(true)} />
        <Making text={busy ? SLOW : ''} busy={busy} />
        <TroubleNote trouble={trouble} source="study_quiz" retry={() => void make(true)} />
        <T size={13} tone="muted" style={{ marginTop: 6 }}>Made automatically from your notes, so a question can be wrong. Trust your lecture over the quiz.</T>
      </View>
    </View>
  )
}

function Round({ items, unsaved, onAnswer, onAgain, onDone }: { items: Any[]; unsaved: boolean; onAnswer: (i: Any, right: boolean) => void; onAgain: (i: Any[]) => void; onDone: () => void }) {
  const { c } = usePrefs()
  const [n, setN] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)   // cards: 'shown'
  const [wrong, setWrong] = useState<Any[]>([])
  const item = items[n] as Any | undefined
  // Shuffled each time a question comes up, and still while it is on screen.
  const options = useMemo(() => (item?.kind === 'question' ? shuffled([item.body.right, ...item.body.wrong]) : []), [item?.id])

  if (!item) {
    const right = items.length - wrong.length
    return (
      <Card style={{ marginTop: 20, padding: 20 }}>
        <T size={20} weight={700} accessibilityRole="header">That is all of them</T>
        <T style={{ marginTop: 6 }}>
          {items[0].kind === 'card' ? `You knew ${right} of ${items.length}.` : `${right} of ${items.length} right.`} {wrong.length ? 'The others are worth one more look, now or another day.' : 'You remembered this lecture well.'}
        </T>
        <View style={{ gap: 10, marginTop: 16 }}>
          {wrong.length > 0 ? <Button label={`Try ${wrong.length === 1 ? 'that one' : `those ${wrong.length}`} again`} onPress={() => onAgain(wrong)} /> : null}
          <Button kind={wrong.length ? 'secondary' : 'primary'} label="Finish" onPress={onDone} />
        </View>
        {unsaved ? <T size={13} tone="muted" style={{ marginTop: 12 }}>Some of these results could not be saved, so they may come up again.</T> : null}
      </Card>
    )
  }

  const result = (right: boolean) => { onAnswer(item, right); if (right) haptic.success(); if (!right) setWrong(w => [...w, item]) }
  const forward = () => { setPicked(null); setN(n + 1) }
  const from = (
    <View style={{ marginTop: 16, borderLeftWidth: 2, borderLeftColor: c.accentBorder, paddingLeft: 12, gap: 2 }}>
      <T size={13} weight={600} tone="accent">From your notes</T>
      <T tone="muted">{item.body.point}</T>
    </View>
  )
  return (
    <Card style={{ marginTop: 20, padding: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T size={14} tone="muted">{n + 1} of {items.length}</T>
        <Link label="Stop here" onPress={onDone} />
      </View>
      <T size={19} weight={700} accessibilityRole="header" style={{ marginTop: 4 }}>{item.kind === 'question' ? item.body.question : item.body.front}</T>
      {item.kind === 'question' ? (
        <>
          <View style={{ marginTop: 16, gap: 10 }} accessibilityRole="radiogroup">
            {options.map(o => {
              const isRight = o === item.body.right, shown = !!picked && (isRight || o === picked)
              return (
                <Pressable key={o} disabled={!!picked} onPress={() => { setPicked(o); result(isRight) }} accessibilityRole="button"
                  style={({ pressed }) => ({
                    minHeight: 52, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12, borderRadius: radius.md, borderWidth: shown && isRight ? 2 : 1,
                    borderStyle: shown && !isRight ? 'dashed' : 'solid', borderColor: shown ? (isRight ? c.accent : c.fgFaint) : c.borderStrong,
                    backgroundColor: shown && isRight ? c.accentSoft : pressed ? c.fill : 'transparent', opacity: picked && !shown ? 0.6 : 1,
                  })}>
                  <T size={16} weight={shown && isRight ? 600 : 400}>{o}</T>
                  {shown ? <T size={13} weight={600} tone={isRight ? 'accent' : 'muted'} style={{ marginTop: 2 }}>{isRight ? (o === picked ? 'Yes, this is right' : 'This is the right answer') : 'Your answer'}</T> : null}
                </Pressable>
              )
            })}
          </View>
          {picked ? <>{from}<Button label={n + 1 < items.length ? 'Next' : 'See how it went'} onPress={forward} style={{ marginTop: 18 }} /></> : null}
        </>
      ) : !picked ? <Button label="Show the answer" onPress={() => setPicked('shown')} style={{ marginTop: 18 }} /> : (
        <>
          <View accessibilityLiveRegion="polite"><T size={17} style={{ marginTop: 14 }}>{item.body.back}</T></View>
          {from}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
            <Button label="I knew it" onPress={() => { result(true); forward() }} style={{ flex: 1 }} />
            <Button kind="secondary" label="Not yet" onPress={() => { result(false); forward() }} style={{ flex: 1 }} />
          </View>
        </>
      )}
      {unsaved ? <T size={13} tone="muted" style={{ marginTop: 12 }}>That result could not be saved. You can carry on.</T> : null}
    </Card>
  )
}
