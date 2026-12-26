// Calling the study-tools edge function from the phone. The shapes, limits
// and wording are shared with the website (lib/shared/studyToolRules.ts); the
// work and every check on the answers are on the server.
//
// Nothing is sent until the student has agreed once: Apple asks for that
// before personal text goes to another company (App Store guideline 5.1.2),
// and it is the same question the Windows app asks (web/lib/serverAgreement.ts).
import { Alert } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { router } from 'expo-router'
import { supabase } from './supabase'
import { capture } from './analytics'
import { trouble, type Result, type StudyAction } from './shared/studyToolRules'

const AGREED = 'demist_study_tools_agreed'
let asking: Promise<boolean> | null = null

async function mayUseServer(): Promise<boolean> {
  try { if (await AsyncStorage.getItem(AGREED) === '1') return true } catch { /* asked again */ }
  asking ??= new Promise<boolean>(resolve => {
    const answer = (yes: boolean) => {
      capture('study_tools_agreement', { yes, platform: 'ios' })
      if (yes) AsyncStorage.setItem(AGREED, '1').catch(() => {})
      asking = null
      resolve(yes)
    }
    Alert.alert('This one uses our server',
      'When you press a study tool, the text it needs from your lecture, such as its transcript or its notes, is sent to our server and to OpenAI, which writes the answer. The sound of your lecture is never sent.\n\nNothing is sent unless you press a tool. We only ask this once.',
      [{ text: 'Not now', style: 'cancel', onPress: () => answer(false) }, { text: 'Use the study tools', onPress: () => answer(true) }])
  })
  return asking
}

export async function studyTool<T>(action: StudyAction, body: Record<string, unknown>): Promise<Result<T>> {
  const started = Date.now()
  const fail = (reason: string, onPro?: boolean): Result<T> => {
    capture('study_tool_failed', { action, reason, platform: 'ios' })
    return { ok: false, trouble: trouble(action, reason, onPro) }
  }
  if (!await mayUseServer()) return { ok: false, trouble: trouble(action, 'not_agreed') }
  try {
    const { data, error } = await supabase.functions.invoke('study-tools', { body: { action, ...body } })
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status
      return fail(status === 401 ? 'signed_out' : status === 429 ? 'rate_limited' : status === undefined ? 'offline' : 'failed')
    }
    if (!data?.ok) return fail(String(data?.reason ?? 'failed'), data?.pro === true)
    capture('study_tool_used', { action, already: data.already === true, seconds: Math.round((Date.now() - started) / 1000), platform: 'ios' })
    return data as Result<T>
  } catch {
    return fail('failed')
  }
}

export function seePro(from: string): void { capture('pro_cta_tapped', { from }); router.push('/pro') }
