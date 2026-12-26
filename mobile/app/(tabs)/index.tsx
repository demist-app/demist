import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { SafeAreaView as TabSafeAreaView } from 'react-native-screens/experimental'
import { useRecording, openSettings } from '../../lib/recording'
import { useAccount } from '../../lib/account'
import { usePrefs, LECTURE_LANGUAGES } from '../../lib/prefs'
import { radius } from '../../lib/theme'
import { Button, Card, ReadAloud, T, Input, Title, ProfileButton, ListGroup, ListRow, Mark, haptic, useReducedMotion } from '../../components/ui'
import { clockFromMs, paragraphs } from '../../lib/format'
import { CheckIcon, ChevronIcon, CloseIcon, FlagIcon, MicIcon, StopIcon } from '../../components/icons'
import { supabase } from '../../lib/supabase'
import { capture, reportWriteFailure } from '../../lib/analytics'
import { noteSubjectChoice } from '../../lib/shared/classNow'
import { HomeCards } from '../../components/home/HomeCards'

function greeting(d = new Date()) {
  const h = d.getHours()
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

// The record button: the one thing this screen is for (2026-12-01
// redesign). A large circle with a slow breathing halo, so it reads as
// "ready" without words. Still when Reduce Motion is on, and while busy.
function RecordButton({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  const { c } = usePrefs()
  const reduced = useReducedMotion()
  const breath = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (reduced || busy) { breath.stopAnimation(); breath.setValue(0); return }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(breath, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(breath, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [reduced, busy])
  const ring = (size: number, from: number, to: number, alpha: number) => (
    <Animated.View pointerEvents="none" style={{
      position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: c.accent, opacity: alpha,
      transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }],
    }} />
  )
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', height: 220 }}>
      {ring(208, 0.92, 1.04, c.dark ? 0.08 : 0.06)}
      {ring(170, 0.95, 1.03, c.dark ? 0.12 : 0.09)}
      <Pressable onPress={onPress} disabled={busy} accessibilityRole="button"
        accessibilityLabel={busy ? 'Getting ready' : 'Start recording'} accessibilityState={{ disabled: busy, busy }}
        style={({ pressed }) => ({
          width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center',
          backgroundColor: c.accentSolid, opacity: busy ? 0.7 : 1,
          transform: [{ scale: pressed ? 0.96 : 1 }],
          shadowColor: c.accentSolid, shadowOpacity: c.dark ? 0.5 : 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 10 },
        })}>
        <MicIcon color={c.onAccent} size={44} />
      </Pressable>
    </View>
  )
}

export default function Record() {
  const rec = useRecording()
  const { profile } = useAccount()
  const { c, font, size, prefs, setPrefs } = usePrefs()
  const scrollRef = useRef<ScrollView>(null)
  const [langOpen, setLangOpen] = useState(false)
  const [wordsOpen, setWordsOpen] = useState(false)

  // Permission to keep the lecture (as web/components/MicCheck.tsx,
  // 2026-11-24). The rule is unchanged: without a declared support need, the
  // transcript (and so the notes) is kept only for a module the student has
  // permission for. What changed is that they are asked, with one tap, rather
  // than finding out afterwards that nothing was kept. Never a gate: "just
  // explain words" records exactly as before.
  const [askPermission, setAskPermission] = useState(false)
  const [permModule, setPermModule] = useState('')
  const [permSaving, setPermSaving] = useState(false)
  const [permError, setPermError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [typing, setTyping] = useState(false)
  const pressStart = async () => {
    const need = profile?.support_need
    if (need && need !== 'none') { void rec.start(); return }
    const module = (rec.subject || profile?.course || '').trim()
    if (module) {
      setChecking(true)
      const { data, error } = await supabase.from('lecturer_consents').select('id')
        // The same match the end of the lecture uses (lib/recording.tsx).
        .ilike('module_name', module.replace(/[%_]/g, ch => '\\' + ch)).limit(1)
      setChecking(false)
      if (error || data?.length) { void rec.start(); return }
    }
    setPermModule(module); setPermError(null); setAskPermission(true)
  }
  const confirmPermission = async () => {
    const name = permModule.trim()
    const uid = (await supabase.auth.getSession()).data.session?.user.id
    if (!name) { setPermError('Add the module name first.'); return }
    if (!uid) { setPermError('That could not be saved. Try again, or record without keeping the transcript.'); return }
    setPermSaving(true); setPermError(null)
    const { error } = await supabase.from('lecturer_consents').upsert({
      user_id: uid, module_name: name, notes: 'Confirmed before recording', granted_at: new Date().toISOString(),
    }, { onConflict: 'user_id,module_name' })
    setPermSaving(false)
    // Never claim permission was recorded unless the row is there: the end of
    // the lecture checks the row, not this sheet.
    if (reportWriteFailure('consent.grant', error)) { setPermError('That could not be saved. Try again, or record without keeping the transcript.'); return }
    capture('consent_granted', { source: 'mic_check', platform: 'ios' })
    if (name !== rec.subject) rec.setSubject(name)
    setAskPermission(false)
    void rec.start()
  }
  const justWords = () => { capture('consent_skipped', { source: 'mic_check', platform: 'ios' }); setAskPermission(false); void rec.start() }
  const wordCount = rec.sessionTerms.length
  const langLabel = LECTURE_LANGUAGES.find(l => l.value === prefs.lectureLanguage)?.label ?? 'English'

  // The student's course fills the box as real text, once. Shown as a faint
  // placeholder it looked filled in but read as a hint; cleared, it stays
  // cleared (the recording still falls back to the course).
  const prefilled = useRef(false)
  useEffect(() => {
    if (prefilled.current || !profile?.course || rec.subject || rec.status !== 'idle') return
    prefilled.current = true
    rec.setSubject(profile.course)
  }, [profile?.course])

  useEffect(() => {
    if (rec.finishedSessionId) {
      const id = rec.finishedSessionId
      rec.clearFinished()
      router.push({ pathname: '/session/[id]', params: { id, fresh: '1' } })
    }
  }, [rec.finishedSessionId])

  const live = rec.status === 'recording' || rec.status === 'stopping'

  if (!live) {
    const busy = rec.status === 'starting' || checking
    const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <SafeAreaView edges={['top']} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32, maxWidth: 560, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
            <Title eyebrow={today} right={<ProfileButton />}>{greeting()}</Title>

            <RecordButton busy={busy} onPress={() => { haptic.firm(); void pressStart() }} />
            <T size={22} weight={700} center style={{ marginTop: 4 }}>{rec.status === 'starting' ? 'Getting ready…' : 'Start recording'}</T>
            <T tone="muted" center style={{ marginTop: 4, marginBottom: 28 }}>Tap when your lecture begins. New words are explained as they come up.</T>

            {rec.error ? (
              <Card style={{ backgroundColor: c.dangerSoft, gap: 12, marginBottom: 20, shadowOpacity: 0 }}>
                <T tone="fg">{rec.error}</T>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button kind="secondary" label="Open Settings" onPress={openSettings} style={{ flex: 1, minHeight: 44 }} />
                  <Button kind="quiet" label="Dismiss" onPress={rec.clearError} style={{ minHeight: 44 }} />
                </View>
              </Card>
            ) : rec.notice ? (
              <Card style={{ marginBottom: 20 }}><T tone="muted">{rec.notice}</T></Card>
            ) : null}

            <ListGroup footer="Your phone writes the lecture down by itself, and the sound never leaves it. You can lock your phone: Demist keeps listening.">
              <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, gap: 12 }}>
                <T weight={500} style={{ width: 70 }}>Module</T>
                <Input
                  value={rec.subject}
                  onChangeText={v => { noteSubjectChoice(); rec.setSubject(v) }}
                  onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
                  placeholder="e.g. Cell Biology"
                  style={{ flex: 1, paddingVertical: 14, color: c.fg, fontSize: size(16), fontFamily: font(400), textAlign: 'right' }}
                  returnKeyType="done"
                  accessibilityLabel="Module or subject"
                />
              </View>
              {/* Set once and rarely changed: one quiet row. */}
              <ListRow title="Lecture language" detail={langLabel} onPress={() => { haptic.tap(); setLangOpen(true) }}
                accessibilityHint="Changes the language the lecture is written down in" />
            </ListGroup>

            <HomeCards busy={busy || typing || askPermission || langOpen} subject={rec.subject} setSubject={rec.setSubject} />

            <Modal visible={langOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setLangOpen(false)}>
              <View style={{ flex: 1, backgroundColor: c.bg, padding: 20 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                  <T size={22} weight={700} style={{ flex: 1 }}>Lecture language</T>
                  <Pressable onPress={() => setLangOpen(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close"
                    style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.fill }}>
                    <CloseIcon color={c.fgMuted} />
                  </Pressable>
                </View>
                <T tone="muted" style={{ marginBottom: 16 }}>The language your lecturer speaks. Your phone needs to know it to write the lecture down.</T>
                <ListGroup>
                  {LECTURE_LANGUAGES.map(l => {
                    const selected = prefs.lectureLanguage === l.value
                    return (
                      <Pressable key={l.value} onPress={() => { haptic.tap(); setPrefs({ lectureLanguage: l.value }); setLangOpen(false) }}
                        accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={l.label}
                        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, backgroundColor: pressed ? c.fill : 'transparent' })}>
                        <T weight={selected ? 600 : 400} tone={selected ? 'accent' : 'fg'} style={{ flex: 1 }}>{l.label}</T>
                        {selected ? <CheckIcon color={c.accent} /> : null}
                      </Pressable>
                    )
                  })}
                </ListGroup>
              </View>
            </Modal>

            <Modal visible={askPermission} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setAskPermission(false)}>
              <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ padding: 20, gap: 12 }} keyboardShouldPersistTaps="handled">
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                  <T size={22} weight={700} style={{ flex: 1 }}>Do you have permission to record this lecture?</T>
                  <Pressable onPress={() => setAskPermission(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Cancel"
                    style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.fill }}>
                    <CloseIcon color={c.fgMuted} />
                  </Pressable>
                </View>
                <T tone="muted">With your lecturer’s permission, Demist keeps the transcript, so you can read it back and get notes afterwards. Without it, new words are still explained, but the transcript isn’t kept.</T>
                <T size={13} weight={600} tone="muted" style={{ marginTop: 4 }}>Module</T>
                <Input value={permModule} onChangeText={setPermModule} placeholder="e.g. Cell Biology" placeholderTextColor={c.fgFaint}
                  accessibilityLabel="Module name" returnKeyType="done"
                  style={{ backgroundColor: c.surface, borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 14, color: c.fg, fontSize: size(16), fontFamily: font(500) }} />
                {permError ? <T size={14} tone="danger">{permError}</T> : null}
                <Button label="Yes, I have permission" onPress={() => { void confirmPermission() }} loading={permSaving} style={{ marginTop: 8 }} />
                <Button kind="secondary" label="Not yet, just explain words" onPress={justWords} disabled={permSaving} />
                <Button kind="quiet" label="How do I ask?" onPress={() => { setAskPermission(false); router.push('/consents') }} />
              </ScrollView>
            </Modal>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    )
  }

  const text = rec.transcript
  const liveParas = text ? paragraphs(text) : ['']
  return (
    // The iOS tab bar floats over the screen. Scroll views are moved clear of
    // it automatically, but this screen ends in a fixed row (Stop, I'm lost),
    // which sat under the bar and was hard to press (user report 2026-12-14).
    // This safe area, unlike react-native-safe-area-context's, counts the tab
    // bar. Android's native tabs already pad the bottom, so iOS only.
    <TabSafeAreaView edges={{ top: true, bottom: Platform.OS === 'ios' }} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        {/* Status row */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, minHeight: 40, borderRadius: 999, backgroundColor: c.calmSoft }}>
            <Mark size={20} level={rec.level} />
            <T weight={700} tone="calm">{rec.status === 'stopping' ? 'Saving…' : 'Listening'}</T>
          </View>
          <T size={20} weight={700} tone="muted" style={{ fontVariant: ['tabular-nums'] }} >{clockFromMs(rec.elapsedMs)}</T>
        </View>
        {rec.subject || profile?.course || wordCount ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, marginTop: -6, marginBottom: 6, minHeight: 32 }}>
            <T size={13} tone="faint" numberOfLines={1} style={{ flex: 1 }}>{rec.subject || profile?.course || ''}</T>
            {wordCount ? (
              <Pressable onPress={() => setWordsOpen(true)} accessibilityRole="button" accessibilityLabel={`${wordCount} new ${wordCount === 1 ? 'word' : 'words'} so far. Show them`}
                hitSlop={8} style={({ pressed }) => ({
                  flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 32, borderRadius: 999,
                  backgroundColor: c.accentSoft, borderWidth: 1, borderColor: c.accentBorder, opacity: pressed ? 0.7 : 1,
                })}>
                <T size={13} weight={600} tone="accent">{wordCount} new {wordCount === 1 ? 'word' : 'words'}</T>
                <ChevronIcon color={c.accent} size={14} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Every word from this lecture so far, newest first. Cards make room
            for each other; nothing is lost, it is all here. */}
        <Modal visible={wordsOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setWordsOpen(false)}>
          <View style={{ flex: 1, backgroundColor: c.bg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 20, paddingBottom: 4 }}>
              <T size={22} weight={700} style={{ flex: 1 }}>New words so far</T>
              <Pressable onPress={() => setWordsOpen(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close"
                style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.fill }}>
                <CloseIcon color={c.fgMuted} />
              </Pressable>
            </View>
            <T size={13} tone="muted" style={{ paddingHorizontal: 20, marginBottom: 12 }}>Still listening. These are saved to your Glossary too.</T>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 8 }}>
              {rec.sessionTerms.map(t => (
                <Card key={t.term} style={{ padding: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <T weight={700} tone="accent">{t.term}</T>
                      <T size={15} style={{ marginTop: 2 }}>{t.definition}</T>
                    </View>
                    <ReadAloud text={`${t.term}. ${t.definition}`} />
                  </View>
                </Card>
              ))}
            </ScrollView>
          </View>
        </Modal>

        {/* Transcript */}
        <ScrollView
          ref={scrollRef}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
          accessibilityLabel="Live transcript"
        >
          {!text && !rec.interim ? (
            <T tone="muted" style={{ marginTop: 24 }}>Words will appear here as the lecturer speaks.</T>
          ) : (
            <View style={{ gap: 14 }}>
              {liveParas.map((p, i) => (
                <T key={i} size={19} selectable>
                  {p}
                  {i === liveParas.length - 1 && rec.interim ? <T size={19} tone="faint">{p ? ' ' : ''}{rec.interim}</T> : null}
                </T>
              ))}
            </View>
          )}
        </ScrollView>

        {/* Term cards */}
        {rec.cards.length > 0 && (
          // Compact: two lines of definition, tap to open the rest. At most
          // three cards, so the transcript always keeps most of the screen.
          <View style={{ paddingHorizontal: 16, gap: 6, paddingBottom: 6 }} accessibilityLiveRegion="polite">
            {rec.cards.map(card => (
              <Card key={card.id} onPress={() => { haptic.tap(); rec.pinCard(card.id) }}
                accessibilityLabel={`${card.term}. ${card.definition}. ${card.pinned ? 'Tap to shorten' : 'Tap to read all and keep it here'}`}
                style={{ paddingVertical: 12, paddingHorizontal: 14, borderLeftWidth: 4, borderLeftColor: c.accent, borderWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <T size={15} weight={700} tone="accent" numberOfLines={1}>{card.term}</T>
                    <T size={14} tone="muted" style={{ marginTop: 1 }} numberOfLines={card.pinned ? undefined : 2}>{card.definition}</T>
                  </View>
                  <ReadAloud text={`${card.term}. ${card.definition}`} />
                  <Pressable onPress={() => rec.dismissCard(card.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Close ${card.term}`}
                    style={{ width: 32, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                    <CloseIcon color={c.fgFaint} />
                  </Pressable>
                </View>
              </Card>
            ))}
          </View>
        )}

        {rec.notice ? <T size={13} tone="muted" style={{ paddingHorizontal: 20, paddingBottom: 6 }}>{rec.notice}</T> : null}

        {/* Controls */}
        <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 }}>
          <Button
            kind="secondary"
            style={{ flex: 1, minHeight: 60 }}
            label={rec.lostCount ? `I'm lost (${rec.lostCount})` : "I'm lost"}
            accessibilityHint="Marks this moment so you can come back to it after the lecture"
            icon={<FlagIcon color={c.accent} />}
            onPress={() => { haptic.press(); rec.markLost() }}
            disabled={rec.status !== 'recording'}
          />
          <Button
            style={{ minHeight: 60, paddingHorizontal: 22 }}
            label="Stop"
            icon={<StopIcon color="#fff" size={14} />}
            loading={rec.status === 'stopping'}
            onPress={() => { haptic.success(); rec.stop() }}
          />
        </View>
      </View>
    </TabSafeAreaView>
  )
}
