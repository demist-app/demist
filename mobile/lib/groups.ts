// Study groups from the phone: the website's own route (web/app/api/groups),
// signed in with the access token instead of cookies. What anyone may see or
// do is decided there. The shapes and wording are in lib/shared/groupRules.ts.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { supabase } from './supabase'

const API = `${process.env.EXPO_PUBLIC_SITE ?? 'https://www.demist.app'}/api/groups`

async function call<T>(path: string, init: RequestInit = {}): Promise<{ data: T | null; error: string | null }> {
  try {
    const token = (await supabase.auth.getSession()).data.session?.access_token
    const res = await fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` } })
    const j = await res.json().catch(() => null)
    return res.ok && j ? { data: j as T, error: null } : { data: null, error: String(j?.error ?? 'failed') }
  } catch { return { data: null, error: 'offline' } }
}

export const groupAction = <T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}) =>
  call<T>('', { method: 'POST', body: JSON.stringify({ action, ...body }) })

export async function groupRead<T>(query: string) {
  const without = await blockedPeople()
  return call<T>(`?${query}${without.length ? `&without=${without.join(',')}` : ''}`)
}

// Blocked classmates, by their place in a group. Kept on this phone; the
// server leaves out what they wrote before it sends anything.
const BLOCKED = 'demist_blocked_classmates'
export async function blockedPeople(): Promise<string[]> {
  try { const v = JSON.parse(await AsyncStorage.getItem(BLOCKED) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(-200) : [] } catch { return [] }
}
export async function setBlocked(memberId: string, on: boolean): Promise<string[]> {
  const rest = (await blockedPeople()).filter(x => x !== memberId)
  const next = on ? [...rest, memberId] : rest
  await AsyncStorage.setItem(BLOCKED, JSON.stringify(next))
  return next
}

// Trying again cannot help with these.
export const FINAL = ['not_found', 'removed', 'blocked', 'too_young', 'age_unknown', 'not_open']
