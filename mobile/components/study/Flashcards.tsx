// Same scheduling as the web flashcards (web/app/(app)/flashcards/page.tsx):
// cards that are due, then up to 15 new ones a day, graded Again/Hard/Good/
// Easy with the same SM-2 update, so a card reviewed on the phone comes up at
// the right time on the laptop and the other way round.
import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Animated, Pressable, ScrollView, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { supabase } from '../../lib/supabase'
import { useAccount } from '../../lib/account'
import { usePrefs } from '../../lib/prefs'
import { capture, reportWriteFailure } from '../../lib/analytics'
import { radius } from '../../lib/theme'
import { Button, Empty, Loading, ReadAloud, Screen, T, Title, haptic, useReducedMotion } from '../ui'
import { CheckIcon } from '../icons'

const NEW_CARDS_PER_DAY = 15

interface FlashCard {
  id: string
  term: string
  definition: string
  sm2_interval: number | null
  sm2_ease: number | null
  sm2_review_count: number | null
}

type Grade = 0 | 1 | 2 | 3

function sm2Update(ease: number, interval: number, grade: Grade) {
  const newEase = Math.max(1.3, Math.min(3.0, ease + ([-0.2, -0.15, 0, 0.15] as const)[grade]))
  let newInterval: number
  if (grade === 0) newInterval = 1
  else if (grade === 1) newInterval = Math.max(1, Math.round(interval * 1.2))
  else if (grade === 2) newInterval = Math.max(1, Math.round(interval * ease))
  // At least a day past Good: for a new card both rounded to 3 days, so Easy
  // did nothing (2026-12-02). Same rule in web/app/(app)/flashcards/page.tsx.
  else newInterval = Math.max(Math.round(interval * ease) + 1, Math.round(interval * ease * 1.3))
  return { interval: newInterval, ease: newEase }
}

const GRADES: { grade: Grade; label: string; hint: string }[] = [
  { grade: 0, label: 'Again', hint: 'Forgotten, show it again soon' },
  { grade: 1, label: 'Hard', hint: 'Remembered with difficulty' },
  { grade: 2, label: 'Good', hint: 'Remembered' },
  { grade: 3, label: 'Easy', hint: 'Remembered without effort' },
]

// When a grade would bring the card back, shown under each grade so the
// choice means something ("Good: 3 days").
function days(n: number): string {
  if (n <= 1) return 'Tomorrow'
  if (n < 30) return `${n} days`
  const m = Math.round(n / 30)
  return m <= 1 ? '1 month' : `${m} months`
}

const COLS = 'id, term, definition, sm2_interval, sm2_ease, sm2_review_count'

// Shown inside the Study tab, which passes its title and switch as `header`.
export default function Flashcards({ header }: { header?: ReactNode }) {
  const { session } = useAccount()
  const { c } = usePrefs()
  const [queue, setQueue] = useState<FlashCard[] | null>(null)
  const [flipped, setFlipped] = useState(false)
  const [done, setDone] = useState(0)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const uid = session?.user.id
    if (!uid) return
    const now = new Date().toISOString()
    const [due, fresh] = await Promise.all([
      supabase.from('terms').select(COLS).eq('user_id', uid).eq('known', false).gt('sm2_review_count', 0).lte('sm2_due_at', now).order('sm2_due_at', { ascending: true }).limit(200),
      supabase.from('terms').select(COLS).eq('user_id', uid).eq('known', false).eq('sm2_review_count', 0).order('created_at', { ascending: true }).limit(NEW_CARDS_PER_DAY),
    ])
    setQueue([...((due.data as FlashCard[]) ?? []), ...((fresh.data as FlashCard[]) ?? [])])
    setFlipped(false)
    setDone(0)
  }, [session?.user.id])

  useFocusEffect(useCallback(() => { void load() }, [load]))

  // A small pop when the card turns over, so the change is felt as well as
  // seen. No movement under Reduce Motion, only the haptic.
  const pop = useRef(new Animated.Value(1)).current
  const reduced = useReducedMotion()
  const flip = (to?: boolean) => {
    haptic.tap()
    setFlipped(f => (to === undefined ? !f : to))
    if (reduced) return
    pop.setValue(0.96)
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 160, useNativeDriver: true }).start()
  }

  const grade = async (g: Grade) => {
    const card = queue?.[0]
    const uid = session?.user.id
    if (!card || !uid || saving) return
    setSaving(true)
    const { interval, ease } = sm2Update(card.sm2_ease ?? 2.5, card.sm2_interval ?? 1, g)
    const { error } = await supabase.from('terms').update({
      sm2_interval: interval,
      sm2_ease: ease,
      sm2_due_at: new Date(Date.now() + interval * 86400000).toISOString(),
      sm2_review_count: (card.sm2_review_count ?? 0) + 1,
    }).eq('id', card.id)
    setSaving(false)
    if (reportWriteFailure('terms.sm2', error)) return
    capture('flashcard_graded', { grade: g, interval, isNew: !card.sm2_review_count, platform: 'ios' })
    void supabase.from('review_log').insert({ user_id: uid, term_id: card.id, grade: g, interval_before: card.sm2_interval, ease_before: card.sm2_ease })
      .then(({ error: e }) => { if (e) console.warn('review_log insert:', e.message) })
    // "Again" goes to the back of today's pile rather than leaving it.
    setQueue(prev => {
      if (!prev) return prev
      const [head, ...rest] = prev
      return g === 0 ? [...rest, { ...head, sm2_review_count: (head.sm2_review_count ?? 0) + 1, sm2_interval: interval, sm2_ease: ease }] : rest
    })
    setFlipped(false)
    setDone(d => d + 1)
    if (g !== 0 && queue.length === 1) haptic.success()
  }

  if (!queue) return <Loading />

  const card = queue[0]
  if (!card) {
    return (
      <Screen>
        {header ?? <Title>Flashcards</Title>}
        {done ? (
          // Finished: a quiet check, the count, and nothing pulling at them.
          <View style={{ paddingVertical: 56, alignItems: 'center', gap: 8 }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: c.calmSoft, marginBottom: 12 }}>
              <CheckIcon color={c.calm} size={34} />
            </View>
            <View accessibilityRole="header"><T size={22} weight={700} center>All done for today</T></View>
            <T tone="muted" center style={{ maxWidth: 300 }}>
              {`You went through ${done} ${done === 1 ? 'card' : 'cards'}. New ones will be ready tomorrow.`}
            </T>
            <Button kind="quiet" label="Check again" onPress={load} style={{ marginTop: 12 }} />
          </View>
        ) : (
          <Empty title="Nothing to review" body="Words from your lectures turn into flashcards here, and come back when they are due." />
        )}
      </Screen>
    )
  }

  const total = done + queue.length
  const flipLabel = card.term

  return (
    <Screen scroll={false} inTabs>
      {header ?? <Title>Flashcards</Title>}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, marginHorizontal: 4 }}>
        <T size={13} weight={600} tone="muted">{`${queue.length} left today`}</T>
        {done ? <T size={13} weight={600} tone="calm">{`${done} done`}</T> : null}
      </View>
      <View accessibilityRole="progressbar" accessibilityLabel="Today's cards" accessibilityValue={{ min: 0, max: total, now: done }}
        style={{ height: 4, borderRadius: 2, backgroundColor: c.dark ? c.surface2 : 'rgba(30,20,51,0.08)', marginBottom: 16, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%`, height: '100%', borderRadius: 2, backgroundColor: c.calm }} />
      </View>

      <Animated.View style={{ flex: 1, maxHeight: 380, transform: [{ scale: pop }] }}>
        {/* Turned over, the card is plain content (it holds the read-aloud
            button, and a button inside a button is two targets in one). */}
        <Pressable
          onPress={() => flip()}
          disabled={flipped}
          accessible={!flipped}
          accessibilityRole={flipped ? undefined : 'button'}
          accessibilityLabel={flipped ? undefined : flipLabel}
          accessibilityHint={flipped ? undefined : 'Shows the explanation'}
          style={{
            flex: 1, backgroundColor: c.surface, borderRadius: radius.xl, overflow: 'hidden',
            borderWidth: flipped || c.dark ? 1 : 0, borderColor: flipped ? c.accentBorder : c.border,
            shadowColor: '#1E1433', shadowOpacity: c.dark ? 0 : 0.08, shadowRadius: 20, shadowOffset: { width: 0, height: 8 },
          }}
        >
          {/* Scrolls when a long explanation meets large text, instead of
              running off the card. */}
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 28 }} showsVerticalScrollIndicator={false}>
            <T size={28} weight={700} center tone={flipped ? 'accent' : 'fg'} style={{ letterSpacing: -0.4 }}>{card.term}</T>
            {flipped ? (
              <>
                <T size={19} center style={{ marginTop: 16 }}>{card.definition}</T>
                <View style={{ alignItems: 'center', marginTop: 20 }}><ReadAloud text={`${card.term}. ${card.definition}`} /></View>
              </>
            ) : (
              <T size={13} weight={500} tone="faint" center style={{ marginTop: 14 }}>Tap to turn over</T>
            )}
          </ScrollView>
        </Pressable>
      </Animated.View>

      <View style={{ marginTop: 20, minHeight: 68 }}>
        {flipped ? (
          <>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {GRADES.map(g => {
                const next = g.grade === 0 ? 'Soon' : days(sm2Update(card.sm2_ease ?? 2.5, card.sm2_interval ?? 1, g.grade).interval)
                const primary = g.grade === 2
                return (
                  <Pressable key={g.grade} onPress={() => { haptic.press(); void grade(g.grade) }} disabled={saving}
                    accessibilityRole="button" accessibilityLabel={`${g.label}. ${g.grade === 0 ? 'Shown again soon' : next === 'Tomorrow' ? 'Back tomorrow' : `Back in ${next}`}`} accessibilityHint={g.hint}
                    accessibilityState={{ disabled: saving }}
                    style={({ pressed }) => ({
                      flex: 1, minHeight: 60, borderRadius: radius.md + 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4,
                      backgroundColor: primary ? c.accentSolid : c.surface2, borderWidth: !primary && c.dark ? 1 : 0, borderColor: c.border,
                      opacity: saving ? 0.5 : pressed ? 0.88 : 1, transform: [{ scale: pressed ? 0.97 : 1 }],
                      ...(!c.dark ? { shadowColor: primary ? c.accentSolid : '#1E1433', shadowOpacity: primary ? 0.22 : 0.05, shadowRadius: primary ? 12 : 8, shadowOffset: { width: 0, height: primary ? 6 : 2 } } : null),
                    })}>
                    <T weight={600} tone={primary ? 'onAccent' : 'fg'}>{g.label}</T>
                    <T size={12} weight={500} tone={primary ? 'onAccent' : 'muted'} style={{ opacity: primary ? 0.85 : 1 }}>{next}</T>
                  </Pressable>
                )
              })}
            </View>
          </>
        ) : (
          <Button kind="secondary" label="Show explanation" onPress={() => flip(true)} />
        )}
      </View>
    </Screen>
  )
}
