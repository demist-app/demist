// Same questions, order and rules as web/app/onboarding/page.tsx, including
// the 16+ check (web/lib/age.ts, shared copy). Accounts created before the age
// check existed skip straight to the birthday question.
//
// 2026-12-02 redesign: a progress bar and a back button at the top, the
// answer button pinned within thumb reach, and choices as full-width iOS
// rows (52pt) instead of small chips. Questions, rules and saves unchanged.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, KeyboardAvoidingView, Platform, Pressable, ScrollView, View, type TextInput } from 'react-native'
import { supabase } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { usePrefs } from '../lib/prefs'
import { capture, reportWriteFailure } from '../lib/analytics'
import { MINIMUM_AGE, meetsMinimumAge } from '../lib/shared/age'
import { Button, Input, ListGroup, Mark, Screen, T, haptic } from '../components/ui'
import { BackIcon, CheckIcon, ChevronIcon } from '../components/icons'
import { radius } from '../lib/theme'

const YEARS = [
  { value: 1, label: '1st year' }, { value: 2, label: '2nd year' }, { value: 3, label: '3rd year' },
  { value: 4, label: '4th year' }, { value: 5, label: '5th year' }, { value: 6, label: '6th year' },
  { value: 7, label: 'Masters' }, { value: 8, label: 'PhD' },
]
const SUPPORT_NEEDS = [
  { value: 'hearing', label: 'Hearing' },
  { value: 'dyslexia', label: 'Reading or dyslexia' },
  { value: 'attention', label: 'Focus or attention' },
  { value: 'language', label: 'English isn’t my first language' },
  { value: 'none', label: 'None of these' },
  { value: 'other', label: 'Prefer not to say' },
]
const HEARD_FROM = [
  { value: 'app_store', label: 'The App Store' },
  { value: 'friend', label: 'A friend or coursemate' },
  { value: 'lecturer', label: 'A lecturer or my university' },
  { value: 'google', label: 'Google' },
  { value: 'ai_assistant', label: 'ChatGPT, Gemini or a similar assistant' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'other', label: 'Somewhere else' },
]

type Step = 'course' | 'year' | 'need' | 'birthday' | 'heard'
const STEPS: Step[] = ['course', 'year', 'need', 'birthday', 'heard']
// Back goes one question earlier. Not from 'heard': the answers are saved by then.
const PREVIOUS: Partial<Record<Step, Step>> = { year: 'course', need: 'year', birthday: 'need' }

// One choice in an inset grouped list: a radio with a tick, or (`go`) an
// answer that moves straight on, shown with a chevron.
function ChoiceRow({ label, selected, onPress, go }: { label: string; selected?: boolean; onPress: () => void; go?: boolean }) {
  const { c } = usePrefs()
  return (
    <Pressable onPress={() => { haptic.tap(); onPress() }}
      accessibilityRole={go ? 'button' : 'radio'} accessibilityState={go ? undefined : { selected: !!selected }} accessibilityLabel={label}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: pressed ? c.fill : 'transparent' })}>
      <T weight={selected ? 600 : 500} tone={selected ? 'accent' : 'fg'} style={{ flex: 1 }}>{label}</T>
      {go ? <ChevronIcon color={c.fgFaint} size={16} /> : selected ? <CheckIcon color={c.accent} /> : null}
    </Pressable>
  )
}

function Question({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    <View style={{ marginBottom: 24 }}>
      <T size={30} weight={700} accessibilityRole="header" style={{ letterSpacing: -0.6 }}>{title}</T>
      {lead ? <T tone="muted" style={{ marginTop: 8 }}>{lead}</T> : null}
      {children}
    </View>
  )
}

export default function Onboarding() {
  const { session, profile, refreshProfile, signOut } = useAccount()
  const { c, font, size } = usePrefs()
  const onlyBirthday = !!profile?.year_of_study
  const [step, setStep] = useState<Step>(onlyBirthday ? 'birthday' : 'course')
  const [course, setCourse] = useState(profile?.course ?? '')
  const [year, setYear] = useState<number | null>(profile?.year_of_study ?? null)
  const [need, setNeed] = useState<string | null>(profile?.support_need ?? null)
  const [day, setDay] = useState('')
  const [month, setMonth] = useState('')
  const [yr, setYr] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tooYoung, setTooYoung] = useState(false)
  const monthRef = useRef<TextInput>(null)
  const yearRef = useRef<TextInput>(null)
  const scrollRef = useRef<ScrollView>(null)

  const dob = useMemo(() => {
    const d = Number(day), m = Number(month), y = Number(yr)
    if (!d || !m || yr.length !== 4) return null
    const date = new Date(Date.UTC(y, m - 1, d))
    if (date.getUTCDate() !== d || date.getUTCMonth() !== m - 1) return null
    return `${yr}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  }, [day, month, yr])

  const index = STEPS.indexOf(step)
  useEffect(() => { scrollRef.current?.scrollTo({ y: 0, animated: false }) }, [step])
  useEffect(() => { if (error) AccessibilityInfo.announceForAccessibility(error) }, [error])

  const input = {
    backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md + 2,
    paddingHorizontal: 16, minHeight: 54, color: c.fg, fontSize: size(17), fontFamily: font(500),
  }

  const saveProfile = async () => {
    const uid = session?.user.id
    if (!uid || !dob || saving) return
    const ok = meetsMinimumAge(dob)
    if (ok === null) { setError('Please check that date.'); return }
    if (!ok) { setTooYoung(true); capture('onboarding_underage', { platform: 'ios' }); return }
    setSaving(true); setError(null)
    const { error } = await supabase.from('profiles').upsert({
      id: uid,
      course: course.trim() || null,
      year_of_study: year,
      support_need: need,
      date_of_birth: dob,
      ai_disclaimer_ack_at: new Date().toISOString(),
    })
    setSaving(false)
    if (reportWriteFailure('profile.onboarding', error)) { setError('Could not save. Check your connection and try again.'); return }
    capture('onboarding_completed', { platform: 'ios', year_of_study: year, support_need: need, birthday_only: onlyBirthday })
    if (onlyBirthday) await refreshProfile()
    else setStep('heard')
  }

  const finishHeard = async (value: string) => {
    const uid = session?.user.id
    capture('heard_about_us', { source: value, platform: 'ios' })
    if (uid) {
      const { error } = await supabase.from('profiles').update({ heard_from: value }).eq('id', uid)
      reportWriteFailure('profile.heard_from', error, { source: value })
    }
    await refreshProfile()
  }

  if (tooYoung) {
    return (
      <Screen scroll={false} edges={['top', 'bottom']} style={{ maxWidth: 480 }}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Mark size={36} />
          <T size={30} weight={700} accessibilityRole="header" style={{ marginTop: 20, marginBottom: 10, letterSpacing: -0.6 }}>
            Demist is for people aged {MINIMUM_AGE} and over
          </T>
          <T tone="muted">
            Recording a lecture records your lecturer too, and that needs permission we can only ask someone {MINIMUM_AGE} or over to get. Thank you for understanding.
          </T>
        </View>
        <Button label="Sign out" kind="secondary" onPress={signOut} style={{ marginBottom: 8 }} />
      </Screen>
    )
  }

  const back = PREVIOUS[step]
  const birthdayBox = (value: string, placeholder: string, label: string, onChange: (t: string) => void, maxLength: number, ref?: React.Ref<TextInput>) => (
    <View style={{ flex: maxLength === 4 ? 1.6 : 1 }}>
      <T size={13} weight={600} tone="muted" style={{ marginBottom: 6, marginLeft: 4 }}>{label}</T>
      <Input ref={ref} style={[input, { textAlign: 'center' }]} value={value} placeholder={placeholder}
        keyboardType="number-pad" maxLength={maxLength} accessibilityLabel={`${label} of birth`} onChangeText={onChange}
        returnKeyType={maxLength === 4 ? 'done' : 'next'} onSubmitEditing={maxLength === 4 ? saveProfile : undefined} />
    </View>
  )

  // The one action for the step, pinned at the bottom.
  const action = {
    course: <Button label={course.trim() ? 'Continue' : 'Skip for now'} kind={course.trim() ? 'primary' : 'secondary'} onPress={() => setStep('year')} />,
    year: <Button label="Continue" disabled={!year} onPress={() => setStep('need')} />,
    need: <Button label="Continue" disabled={!need} onPress={() => setStep('birthday')} />,
    birthday: <Button label="Continue" disabled={!dob} loading={saving} onPress={saveProfile} />,
    heard: <Button kind="quiet" label="Skip" onPress={refreshProfile} />,
  }[step]

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll={false} edges={['top', 'bottom']} style={{ maxWidth: 480, paddingBottom: 8 }}>
        {/* Back, then how far through. Hidden when only the birthday is asked. */}
        {!onlyBirthday ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, marginTop: 4 }}>
            {back ? (
              <Pressable onPress={() => { haptic.tap(); setError(null); setStep(back) }} accessibilityRole="button" accessibilityLabel="Back"
                style={({ pressed }) => ({ width: 44, height: 44, marginLeft: -10, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.fill : 'transparent' })}>
                <BackIcon color={c.fg} />
              </Pressable>
            ) : <View style={{ width: 34 }} />}
            <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: c.dark ? c.surface2 : 'rgba(30,20,51,0.08)', overflow: 'hidden' }}
              accessible accessibilityRole="progressbar" accessibilityLabel={`Question ${index + 1} of ${STEPS.length}`}
              accessibilityValue={{ min: 1, max: STEPS.length, now: index + 1 }}>
              <View style={{ width: `${((index + 1) / STEPS.length) * 100}%`, height: '100%', borderRadius: 3, backgroundColor: c.accent }} />
            </View>
            <T size={13} weight={600} tone="muted" style={{ minWidth: 34, textAlign: 'right' }}>{index + 1} of {STEPS.length}</T>
          </View>
        ) : null}

        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 28, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          {step === 'course' && (
            <>
              <Question title="What are you studying?" lead="We use this to get explanations at the right level." />
              <Input style={input} value={course} onChangeText={setCourse} placeholder="e.g. Molecular Biology"
                returnKeyType="next" onSubmitEditing={() => setStep('year')} accessibilityLabel="Your course" autoFocus={Platform.OS !== 'web'} />
            </>
          )}

          {step === 'year' && (
            <>
              <Question title="What year are you in?" lead="So we get the depth just right." />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }} accessibilityRole="radiogroup">
                {YEARS.map(y => {
                  const selected = year === y.value
                  return (
                    <Pressable key={y.value} onPress={() => { haptic.tap(); setYear(y.value) }}
                      accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={y.label}
                      style={({ pressed }) => ({
                        flexBasis: '47%', flexGrow: 1, minHeight: 56, borderRadius: radius.md + 2, alignItems: 'center', justifyContent: 'center',
                        backgroundColor: selected ? c.accentSolid : c.surface,
                        borderWidth: c.dark && !selected ? 1 : 0, borderColor: c.border,
                        transform: [{ scale: pressed ? 0.97 : 1 }],
                        ...(!c.dark && !selected ? { shadowColor: '#1E1433', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } } : null),
                      })}>
                      <T weight={600} tone={selected ? 'onAccent' : 'fg'}>{y.label}</T>
                    </Pressable>
                  )
                })}
              </View>
            </>
          )}

          {step === 'need' && (
            <>
              <Question title="Does anything make lectures harder to follow?" lead="This tailors Demist to you. You can change it anytime in Settings." />
              <View accessibilityRole="radiogroup">
                <ListGroup>
                  {SUPPORT_NEEDS.map(n => <ChoiceRow key={n.value} label={n.label} selected={need === n.value} onPress={() => setNeed(n.value)} />)}
                </ListGroup>
              </View>
            </>
          )}

          {step === 'birthday' && (
            <>
              <Question title="When’s your birthday?" lead={`Demist is for people aged ${MINIMUM_AGE} and over, so we need to check. We never share this.`} />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {birthdayBox(day, 'DD', 'Day', t => { const v = t.replace(/\D/g, ''); setDay(v); if (v.length === 2) monthRef.current?.focus() }, 2)}
                {birthdayBox(month, 'MM', 'Month', t => { const v = t.replace(/\D/g, ''); setMonth(v); if (v.length === 2) yearRef.current?.focus() }, 2, monthRef)}
                {birthdayBox(yr, 'YYYY', 'Year', t => setYr(t.replace(/\D/g, '')), 4, yearRef)}
              </View>
              <T size={13} tone="muted" style={{ marginTop: 20 }}>Recording a lecture captures your lecturer too, and our Terms make that your responsibility.</T>
              <T size={13} tone="muted" style={{ marginTop: 10 }}>
                Demist’s explanations are written automatically and are occasionally imperfect. Always check anything important against your course materials.
              </T>
            </>
          )}

          {step === 'heard' && (
            <>
              <Question title="One last thing. How did you find us?" lead="One tap. It tells us where to put our effort." />
              <ListGroup>
                {HEARD_FROM.map(h => <ChoiceRow key={h.value} go label={h.label} onPress={() => finishHeard(h.value)} />)}
              </ListGroup>
            </>
          )}

          {!!error && (
            <View accessibilityRole="alert" style={{ marginTop: 16, padding: 12, borderRadius: radius.md, backgroundColor: c.dangerSoft }}>
              <T size={14} weight={500} tone="danger">{error}</T>
            </View>
          )}
        </ScrollView>

        <View style={{ paddingTop: 8 }}>{action}</View>
      </Screen>
    </KeyboardAvoidingView>
  )
}
