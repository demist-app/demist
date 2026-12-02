import { useState } from 'react'
import { Alert, Image, Linking, Pressable, Switch, View } from 'react-native'
import { router } from 'expo-router'
import { supabase } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { usePrefs, FAMILIES, FONT_OPTIONS, TINT_OPTIONS, TEXT_SIZES, type Appearance, type MicMode, type Spacing, type TextSize } from '../lib/prefs'
import { capture, reportWriteFailure, resetAnalytics } from '../lib/analytics'
import { useRecording } from '../lib/recording'
import { radius, TINTS } from '../lib/theme'
import { Button, Card, Chip, Screen, SectionLabel, T, Title, Input, ListGroup, ListRow, Segmented, haptic, ModalBar } from '../components/ui'
import { CheckIcon, ChevronIcon } from '../components/icons'

const SUPPORT_NEEDS = [
  { value: 'hearing', label: 'Hearing' },
  { value: 'dyslexia', label: 'Reading or dyslexia' },
  { value: 'attention', label: 'Focus or attention' },
  { value: 'language', label: 'English isn’t my first language' },
  { value: 'none', label: 'None of these' },
  { value: 'other', label: 'Prefer not to say' },
]
const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'Match phone' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' },
]

export default function Settings() {
  const { session, profile, entitlement, refreshProfile, signOut } = useAccount()
  const { prefs, setPrefs, c, font, size } = usePrefs()
  const rec = useRecording()
  const [course, setCourse] = useState(profile?.course ?? '')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)

  const updateProfile = async (patch: Record<string, unknown>) => {
    const uid = session?.user.id
    if (!uid) return
    const { error } = await supabase.from('profiles').update(patch).eq('id', uid)
    if (reportWriteFailure('profile.settings', error)) Alert.alert('Could not save', 'Check your connection and try again.')
    else await refreshProfile()
  }

  const deleteAccount = async () => {
    if (confirmText !== 'DELETE' || deleting) return
    setDeleting(true)
    capture('account_deletion_initiated', { platform: 'ios' })
    const { error } = await supabase.rpc('delete_user_data')
    if (error) {
      setDeleting(false)
      Alert.alert('Could not delete your account', 'Please try again, or email hello@demist.app and we will do it for you.')
      return
    }
    await supabase.auth.signOut()
    resetAnalytics()
  }

  const confirmSignOut = () => {
    if (rec.status !== 'idle') {
      Alert.alert('A lecture is recording', 'Stop the recording before signing out.')
      return
    }
    void signOut()
  }

  const input = {
    backgroundColor: c.dark ? c.surface2 : 'rgba(30,20,51,0.06)', borderRadius: radius.md,
    paddingHorizontal: 14, paddingVertical: 12, color: c.fg, fontFamily: font(400), fontSize: size(16),
  }
  const email = session?.user.email ?? null
  const initial = (profile?.display_name || email || '').trim().charAt(0).toUpperCase()

  // iOS Settings structure (2026-12-01 redesign): an account card, then
  // inset grouped lists with plain-language footers. Same settings as before.
  return (
    <Screen>
      <ModalBar label="Done" />
      <Title>Settings</Title>

      <Card onPress={() => router.push('/pro')} accessibilityLabel={`Account, ${email ?? 'Guest'}. Demist Pro`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSolid }}>
            {initial ? <T size={22} weight={700} tone="onAccent">{initial}</T> : null}
          </View>
          <View style={{ flex: 1 }}>
            <T size={17} weight={700} numberOfLines={1}>{profile?.display_name || email || 'Guest'}</T>
            <T size={13} tone={entitlement.plan === 'pro' ? 'calm' : 'muted'} style={{ marginTop: 1 }}>
              {entitlement.plan === 'pro' ? 'Demist Pro is active' : 'Free plan. See what Pro adds'}
            </T>
          </View>
          <ChevronIcon color={c.fgFaint} size={16} />
        </View>
      </Card>

      <SectionLabel>Reading comfort</SectionLabel>
      {/* Each font named in itself, so the choice is made by looking. */}
      <ListGroup>
        {FONT_OPTIONS.map(f => {
          const selected = prefs.font === f.value
          return (
            <Pressable key={f.value} onPress={() => { haptic.tap(); setPrefs({ font: f.value }) }} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={f.label}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, backgroundColor: pressed ? c.fill : 'transparent' })}>
              <T style={{ flex: 1, fontFamily: FAMILIES[f.value][selected ? 600 : 400] }} tone={selected ? 'accent' : 'fg'}>{f.label}</T>
              {selected ? <CheckIcon color={c.accent} /> : null}
            </Pressable>
          )
        })}
      </ListGroup>

      <T size={13} weight={600} tone="muted" style={{ marginTop: 20, marginBottom: 8, marginLeft: 4 }}>Text size</T>
      <Segmented<TextSize> value={prefs.textSize} onChange={v => setPrefs({ textSize: v })} options={TEXT_SIZES.map(t => ({ value: t.value, label: t.label }))} />
      <T size={13} weight={600} tone="muted" style={{ marginTop: 16, marginBottom: 8, marginLeft: 4 }}>Line spacing</T>
      <Segmented<Spacing> value={prefs.spacing} onChange={v => setPrefs({ spacing: v })} options={[{ value: 'normal', label: 'Normal' }, { value: 'relaxed', label: 'Relaxed' }]} />
      <T size={13} weight={600} tone="muted" style={{ marginTop: 16, marginBottom: 8, marginLeft: 4 }}>Appearance</T>
      <Segmented<Appearance> value={prefs.appearance} onChange={v => setPrefs({ appearance: v })} options={APPEARANCES} />

      <T size={13} weight={600} tone="muted" style={{ marginTop: 16, marginBottom: 8, marginLeft: 4 }}>Background tint</T>
      <Card>
        {/* Swatches of the actual colours: five in one row, nothing wraps. */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }} accessibilityRole="radiogroup">
          {TINT_OPTIONS.map(t => {
            const selected = prefs.tint === t.value
            const colour = TINTS[t.value]
            return (
              <Pressable key={t.value} onPress={() => { haptic.tap(); setPrefs({ tint: t.value }) }} accessibilityRole="radio" accessibilityState={{ selected }}
                accessibilityLabel={`${t.label} background`} hitSlop={4} style={{ alignItems: 'center', gap: 6, width: 56 }}>
                <View style={{
                  width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
                  backgroundColor: colour ?? c.surface, borderWidth: selected ? 2 : 1, borderColor: selected ? c.accent : c.borderStrong,
                }}>
                  {!colour ? <View style={{ width: 30, height: 1.5, backgroundColor: c.fgFaint, transform: [{ rotate: '-45deg' }] }} /> : null}
                  {selected && colour ? <CheckIcon color="#5B3F8F" size={18} /> : null}
                </View>
                <T size={12} weight={selected ? 600 : 400} tone={selected ? 'accent' : 'muted'}>{t.label}</T>
              </Pressable>
            )
          })}
        </View>
        {c.dark && prefs.tint !== 'none' ? <T size={12} tone="faint" style={{ marginTop: 10 }}>Tints show in light mode.</T> : null}
      </Card>

      <ListGroup style={{ marginTop: 16 }} footer="Shows Demist in shades of grey, for when colour is distracting or too much.">
        <ListRow title="Greyscale" right={
          <Switch value={prefs.greyscale} onValueChange={v => setPrefs({ greyscale: v })} accessibilityLabel="Greyscale"
            // Off track left to iOS: surface2 vanished against the white card.
            trackColor={{ true: c.accentSolid }} />
        } />
      </ListGroup>
      <T size={15} style={{ marginTop: 14, marginLeft: 4 }}>This is how your lecture notes will read.</T>

      <SectionLabel>About you</SectionLabel>
      <Card style={{ gap: 12 }}>
        <T size={13} weight={600} tone="muted">What you study</T>
        <Input style={input} value={course} onChangeText={setCourse} placeholder="e.g. Molecular Biology" placeholderTextColor={c.fgFaint}
          onEndEditing={() => { if ((course.trim() || null) !== (profile?.course ?? null)) void updateProfile({ course: course.trim() || null }) }}
          returnKeyType="done" accessibilityLabel="What you study" />
        <T size={13} weight={600} tone="muted" style={{ marginTop: 4 }}>Anything that makes lectures harder to follow</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SUPPORT_NEEDS.map(n => <Chip key={n.value} label={n.label} selected={profile?.support_need === n.value} onPress={() => updateProfile({ support_need: n.value })} />)}
        </View>
      </Card>

      <SectionLabel>Recording</SectionLabel>
      <ListGroup footer="Transcripts and summaries are kept for modules where your lecturer has said yes, or if you have told us about a support need above.">
        <ListRow title="Lecturer permission" detail="Modules" onPress={() => router.push('/consents')} />
      </ListGroup>

      <SectionLabel>Help and legal</SectionLabel>
      <ListGroup>
        <ListRow title="Help and support" onPress={() => Linking.openURL('https://demist.app/support')} />
        <ListRow title="Privacy Policy" onPress={() => Linking.openURL('https://demist.app/privacy')} />
        <ListRow title="Terms" onPress={() => Linking.openURL('https://demist.app/terms')} />
      </ListGroup>

      <ListGroup style={{ marginTop: 28 }}>
        <ListRow title="Sign out" tone="accent" chevron={false} onPress={confirmSignOut} />
        {!deleteOpen ? <ListRow title="Delete account" tone="danger" chevron={false} onPress={() => setDeleteOpen(true)} /> : null}
      </ListGroup>

      {deleteOpen ? (
        <Card style={{ marginTop: 16, gap: 12, borderWidth: 1, borderColor: c.danger }}>
          <T weight={700}>Delete your account?</T>
          <T tone="muted">This permanently deletes your account, all recordings, words and flashcards, on every device. This cannot be undone.</T>
          <T size={13} tone="muted">Type DELETE to confirm.</T>
          <Input style={input} value={confirmText} onChangeText={setConfirmText} autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Type DELETE to confirm" />
          <Button kind="danger" label="Delete my account" onPress={deleteAccount} loading={deleting} disabled={confirmText !== 'DELETE'} />
          <Button kind="quiet" label="Cancel" onPress={() => { setDeleteOpen(false); setConfirmText('') }} />
        </Card>
      ) : null}

      {prefs.micTestUnlocked ? <MicTest /> : null}

      {/* A 2 second press on the footer opens the hidden microphone test. */}
      <Pressable onPress={() => Linking.openURL('https://www.graceful-minds.org')}
        onLongPress={() => { haptic.firm(); setPrefs({ micTestUnlocked: !prefs.micTestUnlocked }) }} delayLongPress={2000}
        accessibilityRole="link" accessibilityLabel="Graceful Minds website"
        style={{ alignItems: 'center', marginTop: 40, gap: 6 }}>
        <Image source={c.dark ? require('../assets/graceful-minds-logo-dark.png') : require('../assets/graceful-minds-logo.png')}
          style={{ width: 96, height: 96 }} resizeMode="contain" />
        <T size={12} tone="faint">Demist by Graceful Minds</T>
      </Pressable>
    </Screen>
  )
}

// Hidden microphone test (2026-12-02), for comparing iOS audio modes and the
// quiet-speech boost from the back of a room on one TestFlight build. Every
// recording also reports these settings and its levels to analytics
// (recording_stopped), so results can be read there too.
const MIC_MODES: { value: MicMode; label: string }[] = [
  { value: 'default', label: 'Normal' }, { value: 'measurement', label: 'Raw' }, { value: 'videoRecording', label: 'Distance' },
]
function MicTest() {
  const { prefs, setPrefs, c } = usePrefs()
  const { lastMicReport: r } = useRecording()
  const fmt = (db: number | null) => (db == null ? 'none' : `${db} dB`)
  return (
    <>
      <SectionLabel>Microphone test</SectionLabel>
      <T size={13} weight={600} tone="muted" style={{ marginBottom: 8, marginLeft: 4 }}>Microphone mode</T>
      <Segmented<MicMode> value={prefs.micMode} onChange={v => setPrefs({ micMode: v })} options={MIC_MODES} />
      <ListGroup style={{ marginTop: 16 }} footer="Applies from the next recording. Press the footer for 2 seconds to hide this.">
        <ListRow title="Boost quiet speech" chevron={false} right={
          <Switch value={prefs.autoGain} onValueChange={v => setPrefs({ autoGain: v })} accessibilityLabel="Boost quiet speech" trackColor={{ true: c.accentSolid }} />
        } />
      </ListGroup>
      <Card style={{ marginTop: 12, gap: 4 }}>
        <T size={13} weight={600} tone="muted">Last recording</T>
        {r ? (
          <>
            <T>{r.words} words in {Math.floor(r.seconds / 60)}:{String(r.seconds % 60).padStart(2, '0')}, so {r.wpm} a minute</T>
            <T size={13} tone="muted">Room level: quiet end {fmt(r.p10)}, middle {fmt(r.p50)}, loud end {fmt(r.p90)}</T>
            <T size={13} tone="muted">{r.engine === 'analyzer' ? 'New engine' : 'Older engine'}, {MIC_MODES.find(m => m.value === r.micMode)?.label ?? r.micMode} mode, boost {r.autoGain ? 'on' : 'off'}{r.gain != null ? ` (average ${r.gain}x)` : ''}</T>
          </>
        ) : <T tone="muted">Record something, then come back here.</T>}
      </Card>
    </>
  )
}
