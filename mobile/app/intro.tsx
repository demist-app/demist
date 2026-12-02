// A short tap-through after the sign-up questions, once per phone: how a
// lecture works, then an offer of greyscale. Asked for by the founder on
// 2026-10-30 so new students know what to do on their first lecture.
//
// The greyscale slide makes no research claim on purpose: the evidence that
// greyscale helps neurodivergent people specifically is one seven-person
// study, so the copy says what people report instead.
//
// 2026-12-02 redesign: progress as segments at the top beside Skip, a hero
// with the record button's halo, and a gentle fade between slides (none
// under Reduce Motion). VoiceOver hears each new slide's title.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Animated, Pressable, Switch, View } from 'react-native'
import { usePrefs } from '../lib/prefs'
import { capture } from '../lib/analytics'
import { Button, ListGroup, ListRow, Screen, T, haptic, useReducedMotion } from '../components/ui'
import { BookIcon, FlagIcon, MicIcon } from '../components/icons'

interface Slide { icon: (color: string) => ReactNode; title: string; body: string }

const SLIDES: Slide[] = [
  {
    icon: color => <MicIcon color={color} size={40} />,
    title: 'Press record when the lecture starts',
    body: 'Your phone writes down what the lecturer says, as they say it. Lock it and put it away if you like. Demist keeps listening, and the sound never leaves your phone.',
  },
  {
    icon: color => <BookIcon color={color} size={40} />,
    title: 'New words, explained as they come up',
    body: 'When a technical word is said, a short card explains it in plain language. Tap a card to keep it open. Every word goes into your Glossary and becomes a flashcard.',
  },
  {
    icon: color => <FlagIcon color={color} size={40} />,
    title: 'Lost? Tap I’m lost',
    body: 'It marks the moment without stopping anything. After the lecture, you can see what was said around it, with the words explained.',
  },
]
const LAST = SLIDES.length // the greyscale slide comes after these
const GREYSCALE_TITLE = 'Make the screen calmer'

export default function Intro() {
  const { c, prefs, setPrefs } = usePrefs()
  const [step, setStep] = useState(0)
  const reduced = useReducedMotion()
  const fade = useRef(new Animated.Value(1)).current

  const finish = (skipped: boolean) => {
    capture('intro_completed', { platform: 'ios', skipped, at_step: step, greyscale: prefs.greyscale })
    setPrefs({ introSeen: true })
  }

  const go = (to: number) => {
    haptic.tap()
    if (reduced) { setStep(to); return }
    Animated.timing(fade, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
      setStep(to)
      Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: true }).start()
    })
  }

  const slide = SLIDES[step]
  useEffect(() => {
    if (step === 0) return
    AccessibilityInfo.announceForAccessibility(`Step ${step + 1} of ${LAST + 1}. ${slide ? slide.title : GREYSCALE_TITLE}`)
  }, [step, slide])

  return (
    <Screen scroll={false} edges={['top', 'bottom']} style={{ maxWidth: 480 }}>
      {/* Progress segments and Skip share the top row. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 16 }}>
        <View style={{ flex: 1, flexDirection: 'row', gap: 6 }} accessible accessibilityRole="progressbar"
          accessibilityLabel={`Step ${step + 1} of ${LAST + 1}`} accessibilityValue={{ min: 1, max: LAST + 1, now: step + 1 }}>
          {Array.from({ length: LAST + 1 }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? c.accent : c.borderStrong }} />
          ))}
        </View>
        {step < LAST ? (
          <Pressable onPress={() => finish(true)} accessibilityRole="button" accessibilityLabel="Skip the introduction"
            style={({ pressed }) => ({ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <T weight={600} tone="muted">Skip</T>
          </Pressable>
        ) : <View style={{ minWidth: 44 }} />}
      </View>

      <Animated.View style={{
        flex: 1, justifyContent: 'center', alignItems: 'center', gap: 18, opacity: fade,
        transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
      }}>
        {slide ? (
          <>
            {/* The record button's halo, so the first thing taught looks
                like the thing they will press. */}
            <View style={{ width: 168, height: 168, borderRadius: 84, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 10 }} accessible={false}>
              <View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center',
                  shadowColor: '#1E1433', shadowOpacity: c.dark ? 0 : 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }}>
                  {slide.icon(c.accent)}
                </View>
              </View>
            </View>
            <View accessibilityRole="header">
              <T size={28} weight={700} center style={{ letterSpacing: -0.5 }}>{slide.title}</T>
            </View>
            <T size={17} tone="muted" center style={{ maxWidth: 360 }}>{slide.body}</T>
          </>
        ) : (
          <>
            {/* Three colour dots that turn grey with the switch, so the
                change is seen, not just described. */}
            <View style={{ flexDirection: 'row', gap: 12, marginBottom: 10 }} accessible={false}>
              {[c.accentSolid, c.calm, c.danger].map((col, i) => (
                <View key={i} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: col }} />
              ))}
            </View>
            <View accessibilityRole="header">
              <T size={28} weight={700} center style={{ letterSpacing: -0.5 }}>{GREYSCALE_TITLE}</T>
            </View>
            <T size={17} tone="muted" center style={{ maxWidth: 360 }}>
              Many neurodivergent people find colour on screens distracting or tiring. Greyscale takes the colour out so the words stand out. Try it and see how it feels.
            </T>
            <ListGroup style={{ alignSelf: 'stretch', marginTop: 8 }} footer="You can change this anytime in Settings.">
              <ListRow title="Greyscale" right={
                <Switch value={prefs.greyscale} onValueChange={v => { haptic.tap(); setPrefs({ greyscale: v }) }} accessibilityLabel="Greyscale"
                  trackColor={{ true: c.accentSolid }} />
              } />
            </ListGroup>
          </>
        )}
      </Animated.View>

      <View style={{ flexDirection: 'row', gap: 10, paddingTop: 12, paddingBottom: 8 }}>
        {step > 0 ? <Button kind="secondary" label="Back" onPress={() => go(step - 1)} style={{ minHeight: 56, paddingHorizontal: 24 }} /> : null}
        <Button
          label={step < LAST ? 'Next' : 'Start using Demist'}
          onPress={() => (step < LAST ? go(step + 1) : finish(false))}
          style={{ flex: 1, minHeight: 56 }}
        />
      </View>
    </Screen>
  )
}
