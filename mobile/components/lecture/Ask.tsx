// Ask your lecture, as web/components/lecture/AskLecture.tsx. Every answer
// comes from this lecture's transcript, with the lecturer's own sentences
// under it, checked by the server to be really there.
import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import { supabase } from '../../lib/supabase'
import { usePrefs } from '../../lib/prefs'
import { capture, reportWriteFailure } from '../../lib/analytics'
import { studyTool } from '../../lib/studyTools'
import { MAX_QUESTION, type AnswerBody, type Item, type Trouble } from '../../lib/shared/studyToolRules'
import { Button, Card, Chip, Input, T } from '../ui'
import { Link, Making, Problem, TroubleNote, useBox, Waiting } from '../bits'

type Answered = Omit<Item<AnswerBody>, 'id'> & { id: string | null }
const IDEAS = ['What were the main points?', 'What did the lecturer say about the exam?', 'Which examples were used, and what did they show?']
const SAID: Record<AnswerBody['status'], string | null> = {
  answered: null, partly: null,
  quotes_only: 'Here is what the lecturer said about it.',
  unsure: 'We could not find the lecturer’s own words to back up an answer, so we are not showing one. Try asking in another way, or look in the transcript.',
  not_covered: 'This lecture does not seem to cover that. If you think it did, try asking with the words the lecturer used.',
  not_ours: 'We can’t write essays or assignments for you. Ask what the lecturer said about the topic instead, and use the answers to write your own.',
}

export function Ask({ sessionId }: { sessionId: string }) {
  const { c } = usePrefs()
  const box = useBox()
  const [items, setItems] = useState<Answered[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    setFailed(false)
    const { data, error } = await supabase.from('study_items').select('id, body, stats, created_at').eq('session_id', sessionId).eq('kind', 'answer').order('created_at', { ascending: false }).limit(200)
    if (error) setFailed(true); else setItems((data ?? []) as Answered[])
  }, [sessionId])
  useEffect(() => { void load() }, [load])

  if (failed) return <Problem text="Your questions could not be loaded." retry={() => void load()} />
  if (!items) return <Waiting />

  const ask = async () => {
    const q = question.trim()
    if (busy || q.length < 2) return
    setBusy(true); setTrouble(null); setMsg('Reading your lecture. This can take up to half a minute for a long one.')
    const r = await studyTool<{ item: Answered; left: number; unsaved?: boolean }>('ask', { session_id: sessionId, question: q })
    setBusy(false)
    if (!r.ok) { setMsg(''); setTrouble(r.trouble); return }
    capture('lecture_asked', { status: r.item.body.status, quotes: r.item.body.quotes.length, platform: 'ios' })
    setItems(list => [r.item, ...(list ?? [])]); setLeft(r.left); setQuestion('')
    setMsg(r.unsaved ? 'Here is your answer, but it could not be saved. Copy it if you want to keep it.' : r.item.body.status === 'not_ours' ? '' : 'Your answer is below.')
  }
  const remove = async (id: string) => {
    const { error } = await supabase.from('study_items').delete().eq('id', id)
    if (reportWriteFailure('study.answer_remove', error)) { setMsg('That could not be removed. Try again.'); return }
    setItems(list => (list ?? []).filter(i => i.id !== id)); setMsg('Removed.')
  }

  return (
    <View style={{ marginTop: 20 }}>
      <T size={17} weight={700} accessibilityRole="header">Ask about this lecture</T>
      <T size={14} tone="muted" style={{ marginTop: 2, marginBottom: 12 }}>Answers come only from what was said in this lecture.</T>
      <Input value={question} onChangeText={setQuestion} multiline maxLength={MAX_QUESTION} accessibilityLabel="Your question" placeholder="Your question"
        submitBehavior="blurAndSubmit" returnKeyType="send" onSubmitEditing={() => void ask()} style={[box, { minHeight: 76, textAlignVertical: 'top' }]} />
      <Button label={busy ? 'Reading…' : 'Ask'} onPress={() => void ask()} loading={busy} disabled={question.trim().length < 2} style={{ marginTop: 12, minHeight: 48 }} />
      {left !== null && left <= 3 ? <T size={13} tone="muted" style={{ marginTop: 8 }}>{left === 0 ? 'That was your last question for today.' : `${left} ${left === 1 ? 'question' : 'questions'} left today.`}</T> : null}
      {!items.length && !busy ? (
        <View style={{ marginTop: 20, gap: 8, alignItems: 'flex-start' }}>
          <T size={14} tone="muted">Not sure where to start?</T>
          {IDEAS.map(i => <Chip key={i} label={i} selected={false} onPress={() => setQuestion(i)} />)}
        </View>
      ) : null}
      <Making text={msg} />
      <TroubleNote trouble={trouble} source="study_ask" />

      {items.length > 0 ? (
        <View style={{ marginTop: 20, gap: 12 }}>
          {items.map((item, n) => {
            const a = item.body
            return (
              <Card key={item.id ?? `new-${n}-${item.created_at}`}>
                <T size={16} weight={700} accessibilityRole="header">{a.question}</T>
                {a.answer ? <T size={16} selectable style={{ marginTop: 8 }}>{a.answer}</T> : null}
                {SAID[a.status] ? <T style={{ marginTop: 8 }}>{SAID[a.status]}</T> : null}
                {a.missing ? <T size={14} tone="muted" style={{ marginTop: 8 }}>The lecture does not seem to cover this part: {a.missing}</T> : null}
                {a.quotes.length > 0 ? (
                  <View style={{ marginTop: 14, gap: 10 }}>
                    <T size={13} weight={600} tone="accent">In the lecturer’s words</T>
                    {a.quotes.map((q, i) => <View key={i} style={{ borderLeftWidth: 2, borderLeftColor: c.accentBorder, paddingLeft: 12 }}><T selectable tone="muted">{q}</T></View>)}
                  </View>
                ) : null}
                {a.cut ? <T size={13} tone="muted" style={{ marginTop: 8 }}>This lecture is very long, so only about the first four hours were read.</T> : null}
                {item.id ? <Link label="Remove" accessibilityLabel={`Remove the question: ${a.question.slice(0, 80)}`} onPress={() => void remove(item.id!)} /> : null}
              </Card>
            )
          })}
          <T size={13} tone="muted">Answers are made automatically and can be wrong. The quotes are copied from your transcript, so check against those.</T>
        </View>
      ) : null}
    </View>
  )
}
