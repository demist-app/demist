import { DynamicColorIOS, Platform, Pressable, View } from 'react-native'
import { NativeTabs } from 'expo-router/unstable-native-tabs'
import { router, usePathname } from 'expo-router'
import { usePrefs } from '../../lib/prefs'
import { useRecording } from '../../lib/recording'
import { clockFromMs } from '../../lib/format'
import { capture } from '../../lib/analytics'
import { Mark, T, haptic } from '../../components/ui'
import { StopIcon } from '../../components/icons'

// The real iOS tab bar (UITabBar, Liquid Glass on iOS 26) with SF Symbols,
// replacing the JavaScript tab bar that read as a template (2026-12-01
// redesign). Five tabs, the most iOS shows: Settings moved behind the profile button, Flashcards
// and the Glossary share Study. SDK 56 imports from unstable-native-tabs.
export default function TabLayout() {
  const { c, prefs } = usePrefs()
  const { status } = useRecording()
  const pathname = usePathname()
  // Liquid Glass changes its own background with what is under it, so the
  // tint has to be a dynamic colour rather than one picked for our theme.
  const tint = Platform.OS === 'ios' ? DynamicColorIOS(prefs.greyscale ? { light: '#4B4B4B', dark: '#BABABA' } : { light: '#5B3F8F', dark: '#C3B2EA' }) : c.accent
  // iOS writes the badge in white, which dark mode's pale teal hid.
  const badge = prefs.greyscale ? '#696969' : '#2A777A'
  // While a lecture records, every other tab gets a strip above the tab bar
  // with the timer and Stop, so a student who went to Study mid-lecture can
  // stop without finding their way back (user decision 2026-12-14). Not on
  // the Record tab, which has its own Stop. iOS 26+ only (UIKit's tab bar
  // bottom accessory); older iPhones keep the Live badge.
  const live = status === 'recording' || status === 'stopping'
  const showStrip = Platform.OS === 'ios' && live && pathname !== '/'
  return (
    <NativeTabs tintColor={tint} badgeBackgroundColor={badge} minimizeBehavior="never">
      {showStrip ? (
        <NativeTabs.BottomAccessory>
          <RecordingStrip />
        </NativeTabs.BottomAccessory>
      ) : null}
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: 'mic', selected: 'mic.fill' }} md="mic" />
        <NativeTabs.Trigger.Label>Record</NativeTabs.Trigger.Label>
        {/* Obvious from anywhere in the app that a lecture is being recorded. */}
        {/* Rendered only while recording, rather than via `hidden`: the web
            preview showed the badge with hidden set, so do not rely on it. */}
        {status === 'recording' ? <NativeTabs.Trigger.Badge>Live</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="history">
        <NativeTabs.Trigger.Icon sf={{ default: 'doc.text', selected: 'doc.text.fill' }} md="description" />
        <NativeTabs.Trigger.Label>Lectures</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="study">
        <NativeTabs.Trigger.Icon sf={{ default: 'rectangle.stack', selected: 'rectangle.stack.fill' }} md="style" />
        <NativeTabs.Trigger.Label>Study</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="groups">
        <NativeTabs.Trigger.Icon sf={{ default: 'person.2', selected: 'person.2.fill' }} md="group" />
        <NativeTabs.Trigger.Label>Groups</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="space">
        <NativeTabs.Trigger.Icon sf={{ default: 'leaf', selected: 'leaf.fill' }} md="spa" />
        <NativeTabs.Trigger.Label>My Space</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}

// Two targets: the strip itself goes back to the live lecture, the round
// button stops it. Stop is one tap, the same as on the Record tab.
function RecordingStrip() {
  const { c } = usePrefs()
  const rec = useRecording()
  const from = usePathname()
  const stopping = rec.status === 'stopping'
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6, gap: 10 }}>
      <Pressable
        onPress={() => { haptic.tap(); router.navigate('/') }}
        accessibilityRole="button"
        accessibilityLabel={`${stopping ? 'Saving lecture' : 'Recording'}, ${clockFromMs(rec.elapsedMs)}. Go back to the lecture`}
        style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, opacity: pressed ? 0.6 : 1 })}
      >
        <Mark size={18} level={rec.level} />
        <T weight={600} numberOfLines={1}>{stopping ? 'Saving…' : 'Recording'}</T>
        <T weight={600} tone="muted" style={{ fontVariant: ['tabular-nums'] }}>{clockFromMs(rec.elapsedMs)}</T>
      </Pressable>
      <Pressable
        onPress={() => { haptic.success(); capture('stop_strip_pressed', { from }); void rec.stop() }}
        disabled={stopping}
        accessibilityRole="button"
        accessibilityLabel="Stop recording"
        accessibilityState={{ disabled: stopping }}
        hitSlop={6}
        style={({ pressed }) => ({
          width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
          backgroundColor: c.accentSolid, opacity: stopping ? 0.5 : pressed ? 0.8 : 1,
        })}
      >
        <StopIcon color="#fff" size={14} />
      </Pressable>
    </View>
  )
}
