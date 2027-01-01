// The browser limit, on the page and on the server.   npx tsx scripts/test-browser-demo.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveEntitlement, type SubscriptionRow } from '../lib/entitlementRules'
import { lectureCapped, trialRemaining } from '../lib/webTrial'

Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 (X11; CrOS x86_64)' }, configurable: true })
Object.defineProperty(globalThis, 'window', { value: {}, configurable: true })
const now = new Date('2027-01-05T12:00:00Z'), later = '2028-01-01T00:00:00Z'
const sub = (o: Partial<SubscriptionRow>): SubscriptionRow => ({ plan: 'pro', current_period_end: later, stripe_customer_id: null, stripe_subscription_id: null, ...o })
// who, subscription, account created, unlimited in the browser?
const CASES: [string, SubscriptionRow | null, string, boolean][] = [
  ['new account in its free week', null, '2027-01-03T00:00:00Z', false],
  ['account promised 5 hours, week still on', null, '2027-01-01T00:00:00Z', true],
  ['free week over', null, '2026-12-20T00:00:00Z', false],
  ['pays by card', sub({ stripe_subscription_id: 's' }), '2026-12-20T00:00:00Z', true],
  ['pays in the iPhone app', sub({ store_transaction_id: 't' }), '2027-01-03T00:00:00Z', true],
  ['gifted Pro', sub({}), '2026-10-01T00:00:00Z', true],
  ['university offer, new account', sub({ org_code: 'uni' }), '2027-01-03T00:00:00Z', false],
  ['subscription ended', sub({ stripe_subscription_id: 's', current_period_end: '2027-01-01T00:00:00Z' }), '2026-10-01T00:00:00Z', false],
]
for (const [who, s, created, unlimited] of CASES) {
  const e = resolveEntitlement(s, created, now)
  assert.equal(e.browserUnlimited, unlimited, who)
  assert.equal(trialRemaining(3, e.browserUnlimited), unlimited ? null : 0, `${who}: page`)
  if (!unlimited) assert.equal(lectureCapped(e, false), true, `${who}: 10 minutes`)
}
assert.equal(trialRemaining(1, false), 2, 'a Chromebook is counted too')

// The server's rule, run from its own file with the same people.
async function server() {
  const src = readFileSync('../backend/supabase/functions/transcribe/index.ts', 'utf8').replace(/\r/g, '')
  const from = src.indexOf('const DEMO_CALLS'), body = src.slice(from, src.indexOf('\n}\n', from) + 3).replace('supabase: any, userId: string, createdAt: string): Promise<boolean>', 'supabase, userId, createdAt)')
  const over = new Function('Date', 'console', `${body}; return demoOver`)(Object.assign(() => 0, { parse: Date.parse, now: () => now.getTime() }), { error() {} })
  const db = (s: unknown, calls: number, exempt = false, error: unknown = null) => ({ from: (t: string) => { const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: t === 'profiles' ? { web_trial_exempt: exempt } : s, error }), then: (f: (x: unknown) => void) => f({ count: calls, error }) }; return q } })
  for (const [who, s, created, unlimited] of CASES) {
    assert.equal(await over(db(s, 360), 'u', created), !unlimited, `${who}: server`)
    assert.equal(await over(db(s, 359), 'u', created), false, `${who}: server, under the limit`)
  }
  assert.equal(await over(db(null, 999, true), 'u', '2026-10-01T00:00:00Z'), false, 'testers')
  assert.equal(await over(db(null, 999, false, { code: 'x' }), 'u', '2026-10-01T00:00:00Z'), false, 'a failed read cuts nobody off')
  console.log('ALL PASSED')
}
void server()
