// Pieces every group screen uses.
import { useState, type ReactNode } from 'react'
import { Linking, Pressable, View, type TextInputProps } from 'react-native'
import { router } from 'expo-router'
import { usePrefs } from '../../lib/prefs'
import { groupAction } from '../../lib/groups'
import { groupError } from '../../lib/shared/groupRules'
import { Button, haptic, Input, T } from '../ui'
import { BackIcon, CheckIcon } from '../icons'
import { Link, Sheet, Tick, useBox } from '../bits'

export function Back({ label }: { label: string }) {
  const { c } = usePrefs()
  return (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/groups'))} accessibilityRole="button" accessibilityLabel={`Back to ${label}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, minHeight: 44, marginLeft: -6, marginTop: 4, opacity: pressed ? 0.6 : 1 })}>
      <BackIcon color={c.accent} />
      <T weight={600} tone="accent" numberOfLines={1}>{label}</T>
    </Pressable>
  )
}

export function Field({ label, hint, tall, ...props }: TextInputProps & { label: string; hint?: string; tall?: boolean }) {
  const box = useBox()
  return (
    <View>
      <T size={13} weight={600} tone="muted" style={{ marginBottom: 6, marginLeft: 4 }}>{label}</T>
      <Input {...props} accessibilityLabel={label} multiline={tall} style={[box, tall ? { minHeight: 170, textAlignVertical: 'top' } : null]} />
      {hint ? <T size={13} tone="muted" style={{ marginTop: 6, marginLeft: 4 }}>{hint}</T> : null}
    </View>
  )
}

export function Said({ children, bad }: { children: ReactNode; bad?: boolean }) {
  if (!children) return null
  return <View accessibilityLiveRegion={bad ? 'assertive' : 'polite'} style={{ marginVertical: 4 }}><T tone={bad ? 'danger' : 'accent'}>{children}</T></View>
}

/** One of several, as a list with a tick. */
export function Pick({ options, value, onChange }: { options: { value: string; label: string; sub?: string }[]; value: string; onChange: (v: string) => void }) {
  const { c } = usePrefs()
  return (
    <View accessibilityRole="radiogroup" style={{ backgroundColor: c.surface, borderRadius: 14, borderWidth: 1, borderColor: c.border, overflow: 'hidden' }}>
      {options.map((o, i) => (
        <Pressable key={o.value} onPress={() => { haptic.tap(); onChange(o.value) }} accessibilityRole="radio" accessibilityState={{ selected: o.value === value }} accessibilityLabel={o.sub ? `${o.label}, ${o.sub}` : o.label}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: c.border, backgroundColor: pressed ? c.fill : 'transparent' })}>
          <View style={{ flex: 1 }}>
            <T weight={500}>{o.label}</T>
            {o.sub ? <T size={13} tone="muted">{o.sub}</T> : null}
          </View>
          {o.value === value ? <CheckIcon color={c.accent} size={18} /> : null}
        </Pressable>
      ))}
    </View>
  )
}

export const RulesLink = () => <Link label="Rules for sharing and groups" onPress={() => { void Linking.openURL('https://www.demist.app/terms#sharing').catch(() => {}) }} />

/** What sharing means, read and ticked once per group before the first notes. As web/components/AddToGroup.tsx. */
export function ShareRules({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { c } = usePrefs()
  const said = 'I understand, and my university or lecturer allows me to share notes with classmates.'
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.accentBorder, backgroundColor: c.accentSoft, padding: 14, gap: 6 }}>
      <T weight={600}>Before you share for the first time</T>
      {[
        'Everyone in this group can read these notes, including people who join later.',
        'Your transcript and recording are never shared.',
        'To combine your notes with other people’s, our server sends them to OpenAI, without your name.',
        'Share only notes you are allowed to. Anything unkind or unsafe is taken down, and we can stop someone sharing.',
        'You can take your notes back at any time.',
      ].map(x => <View key={x} style={{ flexDirection: 'row', gap: 8 }}><T size={14} tone="accent">•</T><T size={14} style={{ flex: 1 }}>{x}</T></View>)}
      <Pressable accessible={false} onPress={() => onChange(!checked)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
        <Tick on={checked} label={said} onPress={() => onChange(!checked)} />
        <T size={14} style={{ flex: 1 }}>{said}</T>
      </Pressable>
      <RulesLink />
    </View>
  )
}

export function Report({ groupId, lectureId, onClose }: { groupId: string; lectureId?: string; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const send = async () => {
    if (busy) return
    setBusy(true); setError('')
    const r = await groupAction('report', { groupId, lectureId, reason })
    setBusy(false)
    if (r.error) setError(groupError(r.error)); else setSent(true)
  }
  return (
    <Sheet title="Report a problem" onClose={onClose}>
      {sent ? (
        <>
          <T>Thank you. A person at Demist will read this. Nobody in the group is told that you reported it.</T>
          <Button label="Done" onPress={onClose} style={{ marginTop: 8 }} />
        </>
      ) : (
        <>
          <T tone="muted">Tell us about anything unkind, unsafe, or that should not be shared, such as a lecturer’s material they want removed.</T>
          <Field label="What is wrong" tall value={reason} onChangeText={setReason} maxLength={1000} />
          <Said bad>{error}</Said>
          <Button label="Send report" loading={busy} disabled={!reason.trim()} onPress={() => void send()} />
        </>
      )}
    </Sheet>
  )
}
