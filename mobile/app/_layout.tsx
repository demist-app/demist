import { useEffect, useLayoutEffect, useMemo } from 'react'
import { Appearance, Platform } from 'react-native'
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import * as SystemUI from 'expo-system-ui'
import { useFonts } from 'expo-font'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular'
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium'
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold'
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold'
import { AtkinsonHyperlegible_400Regular } from '@expo-google-fonts/atkinson-hyperlegible/400Regular'
import { AtkinsonHyperlegible_700Bold } from '@expo-google-fonts/atkinson-hyperlegible/700Bold'
import { Lexend_400Regular } from '@expo-google-fonts/lexend/400Regular'
import { Lexend_500Medium } from '@expo-google-fonts/lexend/500Medium'
import { Lexend_600SemiBold } from '@expo-google-fonts/lexend/600SemiBold'
import { Lexend_700Bold } from '@expo-google-fonts/lexend/700Bold'
import { PrefsProvider, usePrefs } from '../lib/prefs'
import { AccountProvider, useAccount } from '../lib/account'
import { RecordingProvider } from '../lib/recording'
import { meetsMinimumAge } from '../lib/shared/age'

void SplashScreen.preventAutoHideAsync()

function Gate() {
  const { c, prefs, loaded } = usePrefs()
  const { session, profile, profileLoaded } = useAccount()
  const ready = loaded && session !== undefined && (!session || profileLoaded)

  // Everything iOS draws itself (tab bar, keyboard, alerts, pickers, switches)
  // follows the PHONE's light or dark setting, not the one chosen in Demist, so
  // Dark in Demist on a light phone had a white bar under a dark lecture (user
  // report 2026-12-28). This gives the whole app window the chosen look.
  // 'unspecified' hands it back to the phone.
  useLayoutEffect(() => {
    if (!loaded || Platform.OS === 'web') return
    Appearance.setColorScheme(prefs.appearance === 'system' ? 'unspecified' : prefs.appearance)
  }, [loaded, prefs.appearance])
  // Behind every screen: seen while the phone turns or the keyboard moves.
  useEffect(() => { if (loaded) SystemUI.setBackgroundColorAsync(c.bg).catch(() => {}) }, [loaded, c.bg])
  // Expo Router paints its own background under each tab, light grey unless it
  // is given a theme.
  const theme = useMemo(() => ({
    ...DefaultTheme, dark: c.dark,
    colors: { primary: c.accent, background: c.bg, card: c.bg, text: c.fg, border: c.border, notification: c.calm },
  }), [c])

  useEffect(() => { if (ready) void SplashScreen.hideAsync() }, [ready])
  if (!ready) return null

  const signedIn = !!session
  // Onboarding until the profile has a year of study AND a date of birth that
  // shows 16 or over (web/lib/age.ts). Older accounts made before the age
  // check land on just the birthday question.
  const onboarded = !!profile?.year_of_study && meetsMinimumAge(profile?.date_of_birth) === true

  return (
    <ThemeProvider value={theme}>
      <StatusBar style={c.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && !onboarded}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        {/* The tap-through introduction, once per phone, after the questions. */}
        <Stack.Protected guard={signedIn && onboarded && !prefs.introSeen}>
          <Stack.Screen name="intro" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && onboarded && prefs.introSeen}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="session/[id]" />
          <Stack.Screen name="group/[id]" />
          <Stack.Screen name="class/[id]" />
          <Stack.Screen name="consents" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pro" options={{ presentation: 'modal' }} />
          {/* Opened from the profile button on every tab (it was a tab). */}
          <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
          <Stack.Screen name="dates" options={{ presentation: 'modal' }} />
          <Stack.Screen name="timetable" options={{ presentation: 'modal' }} />
          <Stack.Screen name="captions" options={{ presentation: 'modal' }} />
          <Stack.Screen name="again" />
          <Stack.Screen name="exam" />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  )
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold,
    AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_700Bold,
    Lexend_400Regular, Lexend_500Medium, Lexend_600SemiBold, Lexend_700Bold,
  })
  if (!fontsLoaded) return null

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PrefsProvider>
          <AccountProvider>
            <RecordingProvider>
              <Gate />
            </RecordingProvider>
          </AccountProvider>
        </PrefsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}
