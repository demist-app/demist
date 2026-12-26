// Pieces the newer screens share: a sheet, a text link, a date picker row, and
// what to say while something is made or when it did not work.
import { type ReactNode } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native'
import { usePrefs } from '../lib/prefs'
import { radius } from '../lib/theme'
import { seePro } from '../lib/studyTools'
import type { Trouble } from '../lib/shared/studyToolRules'
import { Button, T } from './ui'
import { CheckIcon, CloseIcon } from './icons'

export function Link({ label, onPress, disabled, tone = 'accent', accessibilityLabel }: { label: string; onPress: () => void; disabled?: boolean; tone?: 'accent' | 'danger'; accessibilityLabel?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <T weight={600} tone={tone}>{label}</T>
    </Pressable>
  )
}

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const { c } = usePrefs()
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 12 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            <T size={22} weight={700} style={{ flex: 1 }} accessibilityRole="header">{title}</T>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close"
              style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.fill }}>
              <CloseIcon color={c.fgMuted} />
            </Pressable>
          </View>
          {children}
        </ScrollView>
        {footer ? <View style={{ padding: 16, paddingBottom: 32, borderTopWidth: 1, borderTopColor: c.border }}>{footer}</View> : null}
      </View>
    </Modal>
  )
}

/** Something that takes a few seconds, read out when it changes. */
export function Making({ text, busy }: { text: string; busy?: boolean }) {
  const { c } = usePrefs()
  if (!text) return null
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
      {busy ? <ActivityIndicator color={c.accent} /> : null}
      <T size={14} tone="muted" style={{ flex: 1 }}>{text}</T>
    </View>
  )
}

export function TroubleNote({ trouble, source, retry }: { trouble: Trouble | null; source: string; retry?: () => void }) {
  const { c } = usePrefs()
  if (!trouble) return null
  return (
    <View accessibilityLiveRegion="assertive" style={{ marginTop: 12, padding: 14, borderRadius: radius.md, borderWidth: 1, borderColor: c.borderStrong, gap: 10 }}>
      <T>{trouble.text}</T>
      {trouble.pro ? <Button kind="secondary" label="See Pro" onPress={() => seePro(source)} style={{ minHeight: 44 }} />
        : retry && trouble.reason !== 'daily_limit' ? <Button kind="secondary" label="Try again" onPress={retry} style={{ minHeight: 44 }} /> : null}
    </View>
  )
}

export function Problem({ text, retry }: { text: string; retry?: () => void }) {
  return <View style={{ marginTop: 24, gap: 12 }}><T>{text}</T>{retry ? <Button kind="secondary" label="Try again" onPress={retry} /> : null}</View>
}
export function Waiting() {
  const { c } = usePrefs()
  return <View style={{ paddingVertical: 40 }}><ActivityIndicator color={c.accent} accessibilityLabel="Loading" /></View>
}

/** A tick box: 44pt to touch, 22pt to look at. */
export function Tick({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  const { c } = usePrefs()
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}
      style={{ width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}>
      <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: on ? c.accentSolid : c.fgFaint, backgroundColor: on ? c.accentSolid : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        {on ? <CheckIcon color="#fff" size={14} /> : null}
      </View>
    </Pressable>
  )
}

export function useBox() {
  const { c, font, size } = usePrefs()
  return { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48, color: c.fg, fontFamily: font(400), fontSize: size(16) } as const
}
