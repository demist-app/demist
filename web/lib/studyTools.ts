// The study tools that need our server's model: asking a lecture a question,
// a quiz, shorter and translated notes, one point explained again, and a
// module's exam sheet. This file is the calls; the shapes and wording are in
// lib/studyToolRules.ts. The work, the limits and every check on the answers
// are in backend/supabase/functions/study-tools.
//
// In the Windows app, where lecture text otherwise stays on the computer,
// nothing is sent until the student has agreed once (lib/serverAgreement.ts).
import { createClient } from '@/lib/supabase'
import { capture } from '@/lib/analytics'
import { mayUseServer } from '@/lib/serverAgreement'
import { trouble, type Result, type StudyAction } from '@/lib/studyToolRules'

export * from '@/lib/studyToolRules'

export async function studyTool<T>(action: StudyAction, body: Record<string, unknown>): Promise<Result<T>> {
  const started = Date.now()
  const fail = (reason: string, onPro?: boolean): Result<T> => {
    capture('study_tool_failed', { action, reason })
    return { ok: false, trouble: trouble(action, reason, onPro) }
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return fail('offline')
  if (!await mayUseServer()) return { ok: false, trouble: trouble(action, 'not_agreed') }
  try {
    const { data, error } = await createClient().functions.invoke('study-tools', { body: { action, ...body } })
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status
      return fail(status === 401 ? 'signed_out' : status === 429 ? 'rate_limited' : status === undefined ? 'offline' : 'failed')
    }
    if (!data?.ok) return fail(String(data?.reason ?? 'failed'), data?.pro === true)
    capture('study_tool_used', { action, already: data.already === true, seconds: Math.round((Date.now() - started) / 1000) })
    return data as Result<T>
  } catch {
    return fail('failed')
  }
}

// ── Saying where the text goes, before the first time ───────────────────────

const TOLD = 'demist_study_tools_told'
export function toldAboutServer(): boolean { try { return localStorage.getItem(TOLD) === '1' } catch { return false } }
export function markTold(): void { try { localStorage.setItem(TOLD, '1') } catch { /* told again next time */ } }
