// Study groups in the browser: remembering an invite, and calling the server.
// The shapes and rules are in lib/groupRules.ts.
export * from './groupRules'

const PENDING = 'demist_pending_group'
export function rememberGroup(code: string) { try { localStorage.setItem(PENDING, code) } catch {} }
export function pendingGroup(): string | null { try { return localStorage.getItem(PENDING) } catch { return null } }
export function forgetGroup() { try { localStorage.removeItem(PENDING) } catch {} }

/** One call for every change. Resolves with an error code rather than throwing. */
export async function groupAction<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch('/api/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) })
    const j = await res.json().catch(() => null)
    return res.ok && j ? { data: j as T, error: null } : { data: null, error: String(j?.error ?? 'failed') }
  } catch { return { data: null, error: 'offline' } }
}

export async function groupRead<T>(query: string): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch(`/api/groups?${query}`, { cache: 'no-store' })
    const j = await res.json().catch(() => null)
    return res.ok && j ? { data: j as T, error: null } : { data: null, error: String(j?.error ?? 'failed') }
  } catch { return { data: null, error: 'offline' } }
}
