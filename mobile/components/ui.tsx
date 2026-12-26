// Small shared pieces. Every bit of text goes through <T> so the reading font,
// text size and spacing from Settings apply everywhere, as on the web.
import { useEffect, useState, type ReactNode } from 'react'
import {
  AccessibilityInfo, ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native'
import { SafeAreaView, type Edge } from 'react-native-safe-area-context'
import { SafeAreaView as TabSafeAreaView } from 'react-native-screens/experimental'
import { router } from 'expo-router'
import * as Speech from 'expo-speech'
import * as Haptics from 'expo-haptics'
import { usePrefs } from '../lib/prefs'
import { useAccount } from '../lib/account'
import { radius } from '../lib/theme'
import { ChevronIcon, SpeakerIcon, StopIcon } from './icons'

// -- Feel (2026-12-01 redesign) --
// Light haptics on the moments that matter, never on every tap, and motion
// that steps aside when the student has Reduce Motion on.
export const haptic = {
  tap: () => { void Haptics.selectionAsync().catch(() => {}) },
  press: () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}) },
  firm: () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}) },
  success: () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}) },
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    let alive = true
    void AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setReduced(v) })
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => { alive = false; sub.remove() }
  }, [])
  return reduced
}

type Weight = 400 | 500 | 600 | 700
type Tone = 'fg' | 'muted' | 'faint' | 'accent' | 'calm' | 'danger' | 'onAccent'

export function T({ children, size = 15, weight = 400, tone = 'fg', style, center, numberOfLines, selectable, accessibilityRole }: {
  children: ReactNode; size?: number; weight?: Weight; tone?: Tone
  style?: StyleProp<TextStyle>; center?: boolean; numberOfLines?: number; selectable?: boolean
  accessibilityRole?: 'header' | 'text'
}) {
  const { c, font, size: sz, lh, letterSpacing } = usePrefs()
  const color = { fg: c.fg, muted: c.fgMuted, faint: c.fgFaint, accent: c.accent, calm: c.calm, danger: c.danger, onAccent: c.onAccent }[tone]
  return (
    <Text
      numberOfLines={numberOfLines}
      selectable={selectable}
      accessibilityRole={accessibilityRole}
      maxFontSizeMultiplier={1.6}
      style={[{ fontFamily: font(weight), fontSize: sz(size), lineHeight: lh(size), color, letterSpacing }, center && { textAlign: 'center' }, style]}
    >
      {children}
    </Text>
  )
}

// Every text box goes through this. React Native 0.85 reuses native text
// inputs between screens, and a reused one keeps the last letter spacing it
// was given unless the new one sets its own: the sign-in code box's spacing
// turned up in the Record screen's placeholder as "C o m p u t e r"
// (first iPhone test, 2026-10-30). So spacing is always set explicitly.
export function Input({ style, ...props }: TextInputProps & { ref?: React.Ref<TextInput> }) {
  const { c } = usePrefs()
  return <TextInput placeholderTextColor={c.fgFaint} maxFontSizeMultiplier={1.6} {...props} style={[{ letterSpacing: 0, textAlign: 'left' }, style]} />
}

export function Screen({ children, scroll = true, edges = ['top'], style, inTabs = false }: {
  children: ReactNode; scroll?: boolean; edges?: Edge[]; style?: StyleProp<ViewStyle>
  // A fixed (non-scrolling) screen shown inside the tabs: keep it clear of the tab bar.
  inTabs?: boolean
}) {
  const { c } = usePrefs()
  const inner = [{ paddingHorizontal: 20, paddingBottom: 32, width: '100%' as const, maxWidth: 720, alignSelf: 'center' as const }, style]
  if (!scroll && inTabs) {
    // A fixed screen inside the tabs ends in controls (the flashcard grades),
    // and the iOS tab bar floats over the bottom of the screen. Only scroll
    // views are moved clear of it automatically, so pad by the tab bar here:
    // this safe area counts it, react-native-safe-area-context's does not.
    // Android's native tabs already pad the bottom.
    return (
      <TabSafeAreaView edges={{ top: edges.includes('top'), bottom: Platform.OS === 'ios' }} style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={[{ flex: 1 }, ...inner]}>{children}</View>
      </TabSafeAreaView>
    )
  }
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: c.bg }}>
      {scroll
        // automaticallyAdjustKeyboardInsets: the keyboard otherwise covers
        // fields low on a long page (Settings' "Type DELETE" box and its
        // button, the lecturer permission form). Space already does this.
        ? <ScrollView contentContainerStyle={inner} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>{children}</ScrollView>
        : <View style={[{ flex: 1 }, ...inner]}>{children}</View>}
    </SafeAreaView>
  )
}

// The iOS large title: 34pt, tight, with room above it. `right` holds one
// quiet accessory (the profile button); `eyebrow` a small line above, such
// as today's date.
// Shared by every modal (Settings, Pro, Lecturer permission) so they dismiss
// the same way, from the same place.
export function ModalBar({ label }: { label: string }) {
  // The iOS sheet's navigation bar: the dismiss action alone at the top
  // right, so the large title below has the full width and never wraps.
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', minHeight: 44, marginTop: 4, marginRight: -4 }}>
      <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}
        style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, opacity: pressed ? 0.6 : 1 })}>
        <T weight={600} tone="accent">{label}</T>
      </Pressable>
    </View>
  )
}

export function Title({ children, sub, right, eyebrow }: { children: ReactNode; sub?: ReactNode; right?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <View style={{ paddingTop: 12, paddingBottom: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
        <View style={{ flex: 1 }} accessibilityRole="header">
          {eyebrow ? <T size={13} weight={600} tone="muted" style={{ marginBottom: 2 }}>{eyebrow}</T> : null}
          <T size={34} weight={700} style={{ letterSpacing: -0.8 }}>{children}</T>
        </View>
        {right}
      </View>
      {sub ? <T tone="muted" style={{ marginTop: 6 }}>{sub}</T> : null}
    </View>
  )
}

// Top right of every tab: the student's initial, opening Settings. Replaces
// the Settings tab (6 tabs down to 4, 2026-12-01).
export function ProfileButton() {
  const { c } = usePrefs()
  const { profile, session } = useAccount()
  const name = profile?.display_name || session?.user?.email || ''
  const initial = name.trim().charAt(0).toUpperCase()
  return (
    <Pressable onPress={() => { haptic.tap(); router.push('/settings') }} hitSlop={8}
      accessibilityRole="button" accessibilityLabel="Settings and account"
      style={({ pressed }) => ({
        width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
        backgroundColor: c.accentSoft, borderWidth: 1, borderColor: c.accentBorder, marginBottom: 4,
        transform: [{ scale: pressed ? 0.94 : 1 }],
      })}>
      {initial ? <T size={16} weight={700} tone="accent">{initial}</T> : <View style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: c.accent }} />}
    </Pressable>
  )
}

export function Card({ children, style, onPress, accessibilityLabel }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string
}) {
  const { c } = usePrefs()
  // Borderless: the white card on the lavender page is enough separation in
  // light mode, with a soft shadow; dark mode keeps a hairline instead.
  const base: ViewStyle = {
    backgroundColor: c.surface, borderRadius: radius.lg, padding: 16,
    borderWidth: c.dark ? 1 : 0, borderColor: c.border,
    shadowColor: '#1E1433', shadowOpacity: c.dark ? 0 : 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 4 },
  }
  if (!onPress) return <View style={[base, style]}>{children}</View>
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [base, style, pressed && { opacity: 0.92, transform: [{ scale: 0.985 }] }]}>
      {children}
    </Pressable>
  )
}

export function Button({ label, onPress, kind = 'primary', loading, disabled, icon, style, accessibilityHint, textTone }: {
  label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'quiet' | 'danger'
  loading?: boolean; disabled?: boolean; icon?: ReactNode; style?: StyleProp<ViewStyle>; accessibilityHint?: string
  /** Overrides the label colour, e.g. a quiet button in danger red. */
  textTone?: Tone
} & Pick<PressableProps, 'onLongPress'>) {
  const { c } = usePrefs()
  const bg = { primary: c.accentSolid, secondary: c.surface2, quiet: 'transparent', danger: c.dangerSoft }[kind]
  const tone: Tone = textTone ?? (kind === 'primary' ? 'onAccent' : kind === 'danger' ? 'danger' : kind === 'quiet' ? 'accent' : 'fg')
  return (
    <Pressable
      onPress={() => { if (kind === 'primary') haptic.press(); onPress() }}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={({ pressed }) => [{
        backgroundColor: bg, borderRadius: radius.md + 2, minHeight: 52, paddingHorizontal: 18,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        borderWidth: kind === 'secondary' && c.dark ? 1 : 0, borderColor: c.border,
        opacity: disabled ? 0.4 : pressed ? 0.88 : 1,
        transform: [{ scale: pressed && !disabled ? 0.98 : 1 }],
        ...(kind === 'primary' && !c.dark ? { shadowColor: c.accentSolid, shadowOpacity: 0.22, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } } : null),
        ...(kind === 'secondary' && !c.dark ? { shadowColor: '#1E1433', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } } : null),
      }, style]}
    >
      {loading ? <ActivityIndicator color={kind === 'primary' ? '#fff' : c.accent} /> : (
        <>{icon}<T weight={600} tone={tone}>{label}</T></>
      )}
    </Pressable>
  )
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { c } = usePrefs()
  return (
    // 36pt chip + 4pt slop each way = the 44pt minimum target, without
    // making a wrapped row of chips look loose.
    <Pressable onPress={() => { haptic.tap(); onPress() }} hitSlop={4} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={label}
      style={{
        paddingHorizontal: 14, paddingVertical: 7, minHeight: 36, justifyContent: 'center', borderRadius: 999,
        backgroundColor: selected ? c.accentSolid : c.surface2,
        borderWidth: c.dark && !selected ? 1 : 0, borderColor: c.border,
      }}>
      <T size={14} weight={600} tone={selected ? 'onAccent' : 'muted'}>{label}</T>
    </Pressable>
  )
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <T size={13} weight={600} tone="muted" style={{ marginTop: 28, marginBottom: 8, marginLeft: 4 }}>{children}</T>
}

export function Loading() {
  const { c } = usePrefs()
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}><ActivityIndicator color={c.accent} /></View>
}

// The Demist waveform: five bars, the middle one teal. The quiet brand mark
// in empty states, and the level meter while listening.
export function Mark({ size = 28, level }: { size?: number; level?: number }) {
  const { c } = usePrefs()
  const shape = [0.45, 0.75, 1, 0.75, 0.45]
  const w = Math.max(3, Math.round(size / 7))
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: w * 0.8, height: size }} accessible={false}>
      {shape.map((k, i) => (
        <View key={i} style={{
          width: w, borderRadius: w / 2, backgroundColor: i === 2 ? c.calm : c.accent,
          height: level === undefined ? size * k : size * 0.25 + size * 0.75 * k * Math.max(0.15, level),
        }} />
      ))}
    </View>
  )
}

// An empty screen always says what goes here and, where there is one, the
// one thing to do next (2026-12-02 audit: empty lists were dead ends).
export function Empty({ title, body, action }: { title: string; body?: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={{ paddingVertical: 56, alignItems: 'center', gap: 8 }}>
      <View style={{ marginBottom: 10, opacity: 0.9 }}><Mark size={34} /></View>
      <T size={19} weight={700} center accessibilityRole="header">{title}</T>
      {body ? <T tone="muted" center style={{ maxWidth: 320 }}>{body}</T> : null}
      {action ? <View style={{ marginTop: 16, alignSelf: 'stretch', paddingHorizontal: 32 }}><Button label={action.label} onPress={action.onPress} /></View> : null}
    </View>
  )
}

// Read aloud, as on the web (ReadAloudButton): British English, one voice at
// a time. expo-speech is the system voice, on the device.
let speakingOwner: (() => void) | null = null
export function ReadAloud({ text, label = 'Read aloud' }: { text: string; label?: string }) {
  const { c } = usePrefs()
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => () => { if (speaking) void Speech.stop() }, [speaking])
  const toggle = () => {
    if (speaking) { void Speech.stop(); setSpeaking(false); return }
    speakingOwner?.()
    void Speech.stop()
    setSpeaking(true)
    speakingOwner = () => setSpeaking(false)
    Speech.speak(text, {
      language: 'en-GB', rate: 0.95,
      onDone: () => setSpeaking(false), onStopped: () => setSpeaking(false), onError: () => setSpeaking(false),
    })
  }
  return (
    <Pressable onPress={toggle} hitSlop={10} accessibilityRole="button" accessibilityLabel={speaking ? 'Stop reading' : label}
      style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft }}>
      {speaking ? <StopIcon color={c.accent} size={14} /> : <SpeakerIcon color={c.accent} size={16} />}
    </Pressable>
  )
}

// -- Inset grouped list, as iOS Settings --
export function ListGroup({ children, footer, style }: { children: ReactNode; footer?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c } = usePrefs()
  const rows = (Array.isArray(children) ? children : [children]).flat().filter(Boolean) as ReactNode[]
  return (
    <View style={style}>
      <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, overflow: 'hidden', borderWidth: c.dark ? 1 : 0, borderColor: c.border }}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 ? <View style={{ height: 1, backgroundColor: c.border, marginLeft: 16 }} /> : null}
            {row}
          </View>
        ))}
      </View>
      {footer ? <T size={13} tone="muted" style={{ marginTop: 8, marginHorizontal: 16 }}>{footer}</T> : null}
    </View>
  )
}

export function ListRow({ title, detail, sub, icon, onPress, right, chevron, tone = 'fg', accessibilityHint }: {
  title: string; detail?: string; sub?: string; icon?: ReactNode; onPress?: () => void; right?: ReactNode
  chevron?: boolean; tone?: Tone; accessibilityHint?: string
}) {
  const { c } = usePrefs()
  const showChevron = chevron ?? !!onPress
  const inner = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 10 }}>
      {icon ? <View style={{ width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft }}>{icon}</View> : null}
      <View style={{ flex: 1 }}>
        <T weight={500} tone={tone}>{title}</T>
        {sub ? <T size={13} tone="muted" style={{ marginTop: 1 }}>{sub}</T> : null}
      </View>
      {detail ? <T size={15} tone="muted" numberOfLines={1} style={{ maxWidth: '45%' }}>{detail}</T> : null}
      {right}
      {showChevron ? <ChevronIcon color={c.fgFaint} size={16} /> : null}
    </View>
  )
  if (!onPress) return inner
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={detail ? `${title}, ${detail}` : title} accessibilityHint={accessibilityHint}
      style={({ pressed }) => ({ backgroundColor: pressed ? c.fill : 'transparent' })}>
      {inner}
    </Pressable>
  )
}

// Two or three options side by side, as the iOS segmented control.
export function Segmented<V extends string>({ value, options, onChange, style }: {
  value: V; options: { value: V; label: string }[]; onChange: (v: V) => void; style?: StyleProp<ViewStyle>
}) {
  const { c } = usePrefs()
  return (
    <View accessibilityRole="tablist" style={[{ flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: c.dark ? c.surface2 : 'rgba(30,20,51,0.06)' }, style]}>
      {options.map(o => {
        const selected = o.value === value
        return (
          <Pressable key={o.value} onPress={() => { if (!selected) { haptic.tap(); onChange(o.value) } }}
            accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={o.label}
            style={{
              flex: 1, minHeight: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
              backgroundColor: selected ? (c.dark ? 'rgba(255,255,255,0.14)' : '#FFFFFF') : 'transparent',
              ...(selected && !c.dark ? { shadowColor: '#1E1433', shadowOpacity: 0.1, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } } : null),
            }}>
            <T size={14} weight={600} tone={selected ? 'fg' : 'muted'}>{o.label}</T>
          </Pressable>
        )
      })}
    </View>
  )
}
