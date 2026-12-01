import { useState } from 'react'
import { Alert, Image, Linking, Pressable, Switch, View } from 'react-native'
import { router } from 'expo-router'
import { supabase } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { usePrefs, FAMILIES, FONT_OPTIONS, TINT_OPTIONS, TEXT_SIZES, type Appearance, type Spacing, type TextSize } from '../lib/prefs'
import { capture, reportWriteFailure, resetAnalytics } from '../lib/analytics'
import { useRecording } from '../lib/recording'
import { radius, TINTS } from '../lib/theme'
import { Button, Card, Chip, Screen, SectionLabel, T, Title, Input, ListGroup, ListRow, Segmented, haptic } from '../components/ui'
import { CheckIcon } from '../components/icons'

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
      <Title right={
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Done"
          style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, opacity: pressed ? 0.6 : 1 })}>
          <T weight={600} tone="accent">Done</T>
        </Pressable>
      }>Settings</Title>

      <Card onPress={() => router.push('/pro')} accessibilityLabel={`Account, ${email ?? 'Guest'}. Demist Pro`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSolid }}>
            {initial ? <T size={22} weight={700} tone="onAccent">{initial}</T> : null}
          </View>
          <View style={{ flex: 1 }}>
            <T size={17} weight={700} numberOfLines={1}>{profile?.display_name || email || 'Guest'}</T>
            <T size={13} tone={entitlement.plan === 'pro' ? 'calm' : 'muted'} style={{ marginTop: 1 }}>
              {entitlement.plan === 'pro' ? 'Demist Pro is active' : 'Demist Pro'}
            </T>
          </View>
        </View>
      </Card>

      <SectionLabel>Reading comfort</SectionLabel>
      {/* Each font named in itself, so the choice is made by looking. */}
      <ListGroup>
        {FONT_OPTIONS.map(f => {
          const selected = prefs.font === f.value
          return (
            <Pressable key={f.value} onPress={() => { haptic.tap(); setPrefs({ font: f.value }) }} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={f.label}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, backgroundColor: pressed ? c.surface2 : 'transparent' })}>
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
            trackColor={{ true: c.accentSolid, false: c.surface2 }} ios_backgroundColor={c.surface2} />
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

      <Pressable onPress={() => Linking.openURL('https://www.graceful-minds.org')} accessibilityRole="link" accessibilityLabel="Graceful Minds website"
        style={{ alignItems: 'center', marginTop: 40, gap: 6 }}>
        <Image source={c.dark ? require('../assets/graceful-minds-logo-dark.png') : require('../assets/graceful-minds-logo.png')}
          style={{ width: 96, height: 96 }} resizeMode="contain" />
        <T size={12} tone="faint">Demist by Graceful Minds</T>
      </Pressable>
    </Screen>
  )
}
