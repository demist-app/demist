// The one free upload, on the page and on the server.   npx tsx scripts/test-free-upload.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as nodeModule from 'node:module'
import { TooLongError, repackForImport } from '../lib/importRepack'

// Newer than the installed Node types.
const { stripTypeScriptTypes } = nodeModule as unknown as { stripTypeScriptTypes(code: string): string }
const src = readFileSync('../backend/supabase/functions/transcribe-audio/index.ts', 'utf8').replace(/\r/g, '')
const body = src.slice(src.indexOf('const FREE_UPLOAD_MINUTES'), src.indexOf('// ── Handler'))
const { freeUpload, shortEnough } = new Function('console', `${stripTypeScriptTypes(body)}; return { freeUpload, shortEnough }`)({ error() {} })

// A browser that "decodes" any file to this many seconds of sound.
let seconds = 0
const g = globalThis as Record<string, unknown>
g.OfflineAudioContext = class { async decodeAudioData() { const length = seconds * 16000; return { numberOfChannels: 1, length, sampleRate: 16000, getChannelData: () => new Float32Array(length).fill(0.1) } } }
// Cannot read the length in advance, so the decoded length has to catch it.
g.Audio = class { set src(_: string) { setTimeout(() => (this as unknown as { onerror(): void }).onerror(), 0) } }
const file = new File([new Uint8Array(10)], 'a.mp3')

const db = (o: { past?: string[]; sub?: object | null; exempt?: boolean; error?: object }) => ({ from: (t: string) => { const r = { data: t === 'usage_events' ? (o.past ?? []).map(event_type => ({ event_type })) : t === 'profiles' ? { web_trial_exempt: !!o.exempt } : o.sub ?? null, error: o.error ?? null }; const q: Record<string, unknown> = { select: () => q, eq: () => q, in: () => q, limit: async () => r, maybeSingle: async () => r }; return q } })
const pro = { plan: 'pro', current_period_end: '2099-01-01T00:00:00Z' }

async function main() {
  const made = 'import_transcribe', failed = 'import_transcribe_failed'
  assert.equal(await freeUpload(db({}), 'u'), 'left', 'first upload')
  assert.equal(await freeUpload(db({ past: [made] }), 'u'), 'used')
  assert.equal(await freeUpload(db({ past: [failed, failed] }), 'u'), 'left', 'a failed upload can be tried again')
  assert.equal(await freeUpload(db({ past: [failed, failed, failed] }), 'u'), 'used', 'but not for ever')
  for (const s of [{ stripe_subscription_id: 's' }, { store_transaction_id: 't' }, {}, { org_code: 'uni', stripe_subscription_id: 's' }])
    assert.equal(await freeUpload(db({ past: [made], sub: { ...pro, ...s } }), 'u'), 'paid', JSON.stringify(s))
  assert.equal(await freeUpload(db({ past: [made], sub: { ...pro, org_code: 'uni' } }), 'u'), 'used', 'university offer')
  assert.equal(await freeUpload(db({ past: [made], sub: { ...pro, current_period_end: '2026-01-01T00:00:00Z' } }), 'u'), 'used', 'ended')
  assert.equal(await freeUpload(db({ past: [made], exempt: true }), 'u'), 'paid', 'testers')
  assert.equal(await freeUpload(db({ past: [made], error: { code: 'x' } }), 'u'), 'paid', 'a failed read cuts nobody off')

  for (const s of [5, 600, 603]) {
    seconds = s
    assert.equal(shortEnough(await (await repackForImport(file, undefined, 10)).arrayBuffer()), true, `${s}s`)
  }
  seconds = 660
  await assert.rejects(repackForImport(file, undefined, 10), (e: unknown) => e instanceof TooLongError && e.minutes === 11)
  // The same 11 minutes sent to the server without asking the page.
  const long = await (await repackForImport(file)).arrayBuffer()
  assert.equal(shortEnough(long), false, 'too long')
  seconds = 60
  const ok = await (await repackForImport(file)).arrayBuffer()
  const change = (at: number, v: number) => { const b = ok.slice(0); new DataView(b).setUint32(at, v, true); return b }
  assert.equal(shortEnough(change(24, 4000)), false, 'a lower rate would hold more minutes')
  assert.equal(shortEnough(change(54, 10)), false, 'size in the header must match')
  assert.equal(shortEnough(new Uint8Array(5000).buffer), false, 'any other file')
  assert.equal(shortEnough(new ArrayBuffer(3)), false, 'a tiny file')
  console.log('ALL PASSED')
}
void main()
