// Lecturer permission per module: the phone's version of the web's
// ConsentModal/ConsentList (web/components/ConsentUnlock.tsx). A consent row
// is what lets a transcript and summary be kept, so a failed write is never
// shown as a saved one.
import { useCallback, useEffect, useState } from 'react'
import { Alert, Pressable, Share, View } from 'react-native'
import { supabase } from '../lib/supabase'
import { useAccount } from '../lib/account'
import { useRecording } from '../lib/recording'
import { usePrefs } from '../lib/prefs'
import { capture, reportWriteFailure } from '../lib/analytics'
import { Button, ListGroup, ListRow, Screen, SectionLabel, T, Title, Input, ModalBar } from '../components/ui'
import Svg, { Path } from 'react-native-svg'

// The iOS share glyph (box with an arrow up), drawn like components/icons.
function ShareIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </Svg>
  )
}

interface Consent { id: string; module_name: string; granted_at: string; notes: string | null }

function emailTemplate(module: string) {
  return `Subject: Permission to use a study aid during ${module} lectures

Dear [Lecturer name],

I use an app called Demist to help me follow technical words during your lectures. It listens through my phone's microphone, explains subject-specific words as they come up, and turns them into flashcards. It doesn't share recordings with anyone.

I'd like to ask for your permission to use it during ${module} sessions. The app asks for written permission before it keeps any transcript or summary.

If you're happy to give permission, a simple reply to this email is enough.

Thank you for your time.
[Your name]`
}

export default function Consents() {
  const { session, profile } = useAccount()
  const { subject } = useRecording()
  const { c, font, size } = usePrefs()
  const [list, setList] = useState<Consent[]>([])
  const [module, setModule] = useState(subject || profile?.course || '')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('lecturer_consents').select('id, module_name, granted_at, notes').order('granted_at', { ascending: false })
    setList((data as Consent[]) ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  const save = async () => {
    const uid = session?.user.id
    const name = module.trim()
    if (!uid || !name) return
    setSaving(true)
    const { error } = await supabase.from('lecturer_consents').upsert({
      user_id: uid, module_name: name, notes: notes.trim() || null, granted_at: new Date().toISOString(),
    }, { onConflict: 'user_id,module_name' })
    setSaving(false)
    if (reportWriteFailure('consent.grant', error)) { Alert.alert('Not saved', "Couldn't record that permission. Please try again."); return }
    capture('consent_granted', { platform: 'ios' })
    setNotes('')
    await load()
  }

  const remove = (cn: Consent) => {
    Alert.alert(`Remove ${cn.module_name}?`, 'New lectures for this module will no longer keep a transcript or summary.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        const { error } = await supabase.from('lecturer_consents').delete().eq('id', cn.id)
        if (!reportWriteFailure('consent.delete', error)) await load()
      } },
    ])
  }

  // Inputs sit inside an inset grouped list, as iOS forms do (2026-12-02).
  const field = { minHeight: 52, paddingHorizontal: 16, paddingVertical: 14, color: c.fg, fontFamily: font(400), fontSize: size(16) }
  const dateOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <Screen edges={['top', 'bottom']}>
      <ModalBar label="Done" />
      <Title
        sub="Your lecturer owns the rights to their live lecture. Once they have said yes in writing, add the module here and Demist will keep transcripts and summaries for it.">Lecturer permission</Title>

      <SectionLabel>Ask your lecturer</SectionLabel>
      <ListGroup footer="A short, polite email you can edit and send from your own account.">
        <ListRow title="Share an email you can send" icon={<ShareIcon color={c.accent} />} onPress={() => {
          capture('consent_template_copied', { platform: 'ios' })
          void Share.share({ message: emailTemplate(module.trim() || 'my module') })
        }} />
      </ListGroup>

      <SectionLabel>Add a module</SectionLabel>
      <ListGroup footer="Use the module name exactly as you type it when recording. Notes are for you, for example the date your lecturer replied.">
        <Input style={field} value={module} onChangeText={setModule} placeholder="Module name"
          returnKeyType="next" accessibilityLabel="Module name" />
        <Input style={field} value={notes} onChangeText={setNotes} placeholder="Notes (optional)"
          maxLength={300} returnKeyType="done" accessibilityLabel="Notes, optional" />
      </ListGroup>
      <Button label="My lecturer has said yes" onPress={save} loading={saving} disabled={!module.trim()} style={{ marginTop: 16 }} />

      <SectionLabel>Modules with permission</SectionLabel>
      <ListGroup>
        {list.length === 0 ? (
          <View style={{ minHeight: 52, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12 }}><T tone="muted">None yet. Add a module above once your lecturer has said yes.</T></View>
        ) : list.map(cn => (
          <View key={cn.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingLeft: 16, paddingRight: 6, paddingVertical: 10 }}>
            <View style={{ flex: 1 }}>
              <T weight={600}>{cn.module_name}</T>
              <T size={13} tone="muted" style={{ marginTop: 1 }}>Added {dateOf(cn.granted_at)}{cn.notes ? `. ${cn.notes}` : ''}</T>
            </View>
            <Pressable onPress={() => remove(cn)} accessibilityRole="button" accessibilityLabel={`Remove ${cn.module_name}`}
              style={({ pressed }) => ({ minHeight: 44, minWidth: 44, paddingHorizontal: 10, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <T size={15} weight={600} tone="danger">Remove</T>
            </Pressable>
          </View>
        ))}
      </ListGroup>
    </Screen>
  )
}
