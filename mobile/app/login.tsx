import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, KeyboardAvoidingView, Linking, Platform, Pressable, View, type TextInput } from 'react-native'
import { supabase } from '../lib/supabase'
import { capture } from '../lib/analytics'
import { emailSuggestion } from '../lib/shared/emailTypo'
import { usePrefs } from '../lib/prefs'
import { Button, Input, Mark, Screen, T, haptic, useReducedMotion } from '../components/ui'
import { radius } from '../lib/theme'

type Step = 'email' | 'code' | 'password'

// App Review cannot receive a sign-in email, so this one address signs in
// with a password instead (set by web/scripts/set-review-password.mjs).
// Everyone else only ever sees the emailed code.
const REVIEW_EMAIL = 'store-demo@demist.app'
const CODE_LENGTH = 6

// A quiet text link with a full 44pt touch target (2026-12-02 redesign).
function TextLink({ label, onPress, tone = 'accent', disabled, role = 'button' }: {
  label: string; onPress: () => void; tone?: 'accent' | 'muted' | 'faint'; disabled?: boolean; role?: 'button' | 'link'
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole={role} accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, opacity: pressed ? 0.6 : 1 })}>
      <T size={14} weight={600} tone={tone}>{label}</T>
    </Pressable>
  )
}

export default function Login() {
  const { c, font, size } = usePrefs()
  const reduced = useReducedMotion()
  const [step, setStep] = useState<Step>('email')
  const [email, setEmail] = useState('')
  // The address we asked "did you mean" about. Pressing Send again keeps it.
  const [asked, setAsked] = useState('')
  const meant = asked && asked === email ? emailSuggestion(email) : null
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState(0)
  const [codeFocused, setCodeFocused] = useState(false)
  const codeRef = useRef<TextInput>(null)

  // The brand mark rises in once when the screen opens; still under Reduce Motion.
  const enter = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced) { enter.setValue(1); return }
    Animated.timing(enter, { toValue: 1, duration: 520, useNativeDriver: true }).start()
  }, [reduced, enter])

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown(cooldown - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  // VoiceOver hears the error as soon as it appears.
  useEffect(() => { if (error) AccessibilityInfo.announceForAccessibility(error) }, [error])

  const input = {
    backgroundColor: c.surface, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md + 2,
    paddingHorizontal: 16, minHeight: 54, color: c.fg, fontSize: size(17), fontFamily: font(500),
  }

  const fail = (message: string) => { haptic.firm(); setError(message) }

  const sendCode = async () => {
    const e = email.trim().toLowerCase()
    if (!e) return
    if (e === REVIEW_EMAIL) { setStep('password'); return }
    const suggestion = emailSuggestion(e)
    if (suggestion && asked !== email) { setAsked(email); AccessibilityInfo.announceForAccessibility(`Did you mean ${suggestion}?`); return }
    setLoading(true); setError('')
    const { error } = await supabase.auth.signInWithOtp({ email: e, options: { shouldCreateUser: true } })
    setLoading(false)
    if (error) {
      fail(error.status === 429 ? 'Please wait a minute before asking for another code.' : 'Could not send a code. Check the address and your connection.')
      return
    }
    setStep('code'); setCooldown(60)
    setTimeout(() => codeRef.current?.focus(), 150)
  }

  const verify = async () => {
    if (code.length < CODE_LENGTH) return
    setLoading(true); setError('')
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' })
    setLoading(false)
    if (error) { fail('That code did not work. Check your email and try again.'); capture('otp_verify_failed', { platform: 'ios' }); return }
    haptic.success()
    capture('signed_in', { platform: 'ios', method: 'otp' })
  }

  const signInWithPassword = async () => {
    setLoading(true); setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: REVIEW_EMAIL, password })
    setLoading(false)
    if (error) fail('That password did not work.')
  }

  const heading = { email: 'Sign in', code: 'Check your email', password: 'Review account' }[step]
  const lead = {
    email: 'We will email you a 6-digit code. No password needed.',
    code: `We sent a code to ${email.trim()}. Not there in a minute? Check the address is right, and look in your junk or spam folder.`,
    password: `Enter the password for ${REVIEW_EMAIL}.`,
  }[step]

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll={false} edges={['top', 'bottom']} style={{ maxWidth: 440 }}>
        {/* Brand moment: the Demist mark, large, with room around it. */}
        <Animated.View style={{
          flex: 1, justifyContent: 'center', alignItems: 'center', minHeight: 150, opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
        }} accessible accessibilityRole="header" accessibilityLabel="Demist, by Graceful Minds">
          <Mark size={52} />
          <T size={30} weight={700} style={{ marginTop: 14, letterSpacing: -0.6 }}>Demist</T>
          <T size={13} tone="muted" style={{ marginTop: 2 }}>by Graceful Minds</T>
        </Animated.View>

        <View>
          <View accessibilityRole="header">
            <T size={24} weight={700} style={{ letterSpacing: -0.4 }}>{heading}</T>
          </View>
          <T tone="muted" style={{ marginTop: 6, marginBottom: 20 }}>{lead}</T>

          {step === 'email' && (
            <>
              <Input
                style={input} value={email} onChangeText={t => { setEmail(t); if (error) setError('') }}
                placeholder="you@university.ac.uk"
                keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
                textContentType="emailAddress" returnKeyType="next" onSubmitEditing={sendCode}
                accessibilityLabel="Email address"
              />
              {meant ? (
                <View style={{ marginTop: 10 }}>
                  <T size={15}>Did you mean {meant}?</T>
                  <TextLink label="Yes, use that" onPress={() => { haptic.tap(); setEmail(meant) }} />
                </View>
              ) : null}
              <Button style={{ marginTop: 12 }} label="Send code" onPress={sendCode} loading={loading} disabled={!email.trim()} />
            </>
          )}

          {step === 'code' && (
            <>
              {/* One real text box (so the code can be filled in from Mail),
                  drawn as six boxes. The boxes are only a picture of it. */}
              <View style={{ height: 60 }}>
                <View style={{ flexDirection: 'row', gap: 8, height: '100%' }} accessible={false} importantForAccessibility="no-hide-descendants">
                  {Array.from({ length: CODE_LENGTH }, (_, i) => {
                    const active = codeFocused && (i === code.length || (i === CODE_LENGTH - 1 && code.length === CODE_LENGTH))
                    return (
                      <View key={i} style={{
                        flex: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface,
                        borderWidth: active ? 2 : 1, borderColor: active ? c.accent : error ? c.danger : c.borderStrong,
                      }}>
                        <T size={24} weight={700}>{code[i] ?? ''}</T>
                      </View>
                    )
                  })}
                </View>
                <Input
                  ref={codeRef}
                  style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, color: 'transparent', fontSize: 1, opacity: Platform.OS === 'web' ? 0 : 0.02 }}
                  caretHidden
                  value={code} onChangeText={t => { setCode(t.replace(/\D/g, '').slice(0, CODE_LENGTH)); if (error) setError('') }}
                  onFocus={() => setCodeFocused(true)} onBlur={() => setCodeFocused(false)}
                  keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
                  maxLength={CODE_LENGTH} onSubmitEditing={verify} accessibilityLabel="6-digit code"
                  accessibilityValue={{ text: code ? code.split('').join(' ') : 'empty' }}
                />
              </View>
              <Button style={{ marginTop: 16 }} label="Continue" onPress={verify} loading={loading} disabled={code.length < CODE_LENGTH} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                <TextLink label="Use a different email" tone="muted" onPress={() => { setStep('email'); setCode(''); setError('') }} />
                <TextLink label={cooldown > 0 ? `Send again in ${cooldown}s` : 'Send again'} tone={cooldown > 0 ? 'muted' : 'accent'}
                  disabled={cooldown > 0} onPress={sendCode} />
              </View>
            </>
          )}

          {step === 'password' && (
            <>
              <Input style={input} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
                textContentType="password" onSubmitEditing={signInWithPassword} accessibilityLabel="Password" />
              <Button style={{ marginTop: 12 }} label="Sign in" onPress={signInWithPassword} loading={loading} disabled={!password} />
              <View style={{ flexDirection: 'row', marginTop: 6 }}>
                <TextLink label="Back" tone="muted" onPress={() => { setStep('email'); setPassword(''); setError('') }} />
              </View>
            </>
          )}

          {!!error && (
            <View accessibilityRole="alert" style={{ marginTop: 12, padding: 12, borderRadius: radius.md, backgroundColor: c.dangerSoft }}>
              <T size={14} weight={500} tone="danger">{error}</T>
            </View>
          )}
        </View>

        <View style={{ flex: 0.5, minHeight: 24 }} />
        <View style={{ alignItems: 'center', paddingBottom: 4 }}>
          <T size={12} tone="muted" center>By continuing you agree to our</T>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20 }}>
            <TextLink role="link" label="Terms" onPress={() => Linking.openURL('https://demist.app/terms')} />
            <TextLink role="link" label="Privacy Policy" onPress={() => Linking.openURL('https://demist.app/privacy')} />
          </View>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  )
}
