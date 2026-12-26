// The link to a lecture's notes for classmates, made by the website's own
// route (web/app/api/notes/share), which copies the saved notes and checks
// who may share. The phone signs in with its access token instead of cookies.
import { supabase } from './supabase'

const URL_ = 'https://www.demist.app/api/notes/share'
// As GROUP_ERRORS in web/lib/groups.ts.
const SAID: Record<string, string> = {
  removed: 'We took this down after a report. If you think that is wrong, email hello@demist.app and a person will look at it again.',
  blocked: 'Sharing is switched off for your account after a report. If you think that is wrong, email hello@demist.app and a person will look at it again.',
  too_young: 'Shared notes are for people aged 16 and over.',
  age_unknown: 'Add your date of birth first. Sharing is for people aged 16 and over.',
}
export const TAKEN_DOWN = SAID.removed

async function call(method: 'POST' | 'DELETE', sessionId: string): Promise<{ status: number; body: { id?: string; url?: string; error?: string } }> {
  const token = (await supabase.auth.getSession()).data.session?.access_token
  const res = await fetch(URL_, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` }, body: JSON.stringify({ sessionId }) })
  return { status: res.status, body: await res.json().catch(() => ({})) }
}

export async function makeShareLink(sessionId: string): Promise<{ id: string; url: string } | { problem: string }> {
  try {
    const { status, body } = await call('POST', sessionId)
    if (status === 200 && body.id && body.url) return { id: body.id, url: body.url }
    return { problem: SAID[body.error ?? ''] ?? 'Could not share these notes. Try again.' }
  } catch { return { problem: 'Could not share these notes. Check your connection and try again.' } }
}
export async function stopShareLink(sessionId: string): Promise<boolean> {
  try { return (await call('DELETE', sessionId)).status === 200 } catch { return false }
}
