import { DynamicColorIOS, Platform } from 'react-native'
import { NativeTabs } from 'expo-router/unstable-native-tabs'
import { usePrefs } from '../../lib/prefs'
import { useRecording } from '../../lib/recording'

// The real iOS tab bar (UITabBar, Liquid Glass on iOS 26) with SF Symbols,
// replacing the JavaScript tab bar that read as a template (2026-12-01
// redesign). Four tabs: Settings moved behind the profile button, Flashcards
// and the Glossary share Study. SDK 56 imports from unstable-native-tabs.
export default function TabLayout() {
  const { c } = usePrefs()
  const { status } = useRecording()
  // Liquid Glass changes its own background with what is under it, so the
  // tint has to be a dynamic colour rather than one picked for our theme.
  const tint = Platform.OS === 'ios' ? DynamicColorIOS({ light: '#5B3F8F', dark: '#C3B2EA' }) : c.accent
  return (
    <NativeTabs tintColor={tint} badgeBackgroundColor={c.calm} minimizeBehavior="never">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: 'mic', selected: 'mic.fill' }} md="mic" />
        <NativeTabs.Trigger.Label>Record</NativeTabs.Trigger.Label>
        {/* Obvious from anywhere in the app that a lecture is being recorded. */}
        <NativeTabs.Trigger.Badge hidden={status !== 'recording'}>Live</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="history">
        <NativeTabs.Trigger.Icon sf={{ default: 'doc.text', selected: 'doc.text.fill' }} md="description" />
        <NativeTabs.Trigger.Label>Lectures</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="study">
        <NativeTabs.Trigger.Icon sf={{ default: 'rectangle.stack', selected: 'rectangle.stack.fill' }} md="style" />
        <NativeTabs.Trigger.Label>Study</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="space">
        <NativeTabs.Trigger.Icon sf={{ default: 'leaf', selected: 'leaf.fill' }} md="spa" />
        <NativeTabs.Trigger.Label>My Space</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  )
}
