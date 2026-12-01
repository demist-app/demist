// Why did each student's FIRST recording end? Sorts every first recording in a
// window into one bucket, so the first-lecture fix targets the biggest real
// cause (docs/designs/office-led-first-lecture-plan.md, step 2).
//
//   node scripts/first-session-report.mjs --self-test
//   node scripts/first-session-report.mjs --since 2026-10-01 [--until 2026-12-01]
//
// Live runs read PostHog with a personal API key (read access to the project):
//   POSTHOG_PERSONAL_API_KEY and POSTHOG_PROJECT_ID in web/.env.local
// Internal and test accounts ($internal_or_test_user) are left out.
//
// Buckets, first match wins:
//   error     mic permission refused, the desktop engine failed to start, or a
//             stop for auth_expired / mic_lost / share_ended / native_fatal. A
//             native error or notice during recording only counts when no words
//             were ever shown: on the 2026-12-01 run, 6 of 26 recordings with a
//             fatal code were long lectures that worked anyway.
//   silent    the summary says most chunks were silent and no words were shown
//   closed    no stop event at all, or end_reason page_unload
//   unknown   stopped before end_reason existed (before 2026-12-01): a tab close
//             used to send the same event as the stop button, so these cannot be
//             split into testing and gave up
//   testing   stopped by the student under 2 minutes, words were shown
//   gave_up   stopped by the student under 2 minutes, no words shown
//   real_use  2 minutes or longer
// Codes this script does not know are reported as unclassified, never dropped.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SHORT_SECONDS = 120
const FATAL_CODES = new Set(['engine_died', 'engine_unresponsive', 'audio_context_failed', 'capture_starved', 'mic_muted', 'mic_silent', 'other'])
const NOTICE_CODES = new Set(['mic_too_quiet', 'system_audio_silent', 'engine_still_loading', 'terms_paused'])
// source_switch: System audio heard nothing and the student switched to the mic.
const ERROR_REASONS = new Set(['auth_expired', 'mic_lost', 'share_ended', 'native_fatal', 'source_switch'])
const USER_REASONS = new Set(['user_stop', 'extension_stop'])
export const BUCKETS = ['error', 'silent', 'closed', 'unknown', 'testing', 'gave_up', 'real_use']

// events: one person's events for one recording, oldest first:
// { event, props }. Returns { bucket, seconds, unclassified: [codes] }.
export function classify(events) {
  const unclassified = []
  const stop = events.find(e => e.event === 'recording_stopped')
  const summary = events.find(e => /^session_(summary_shown|summary_empty|summary_skipped|detection_failed)$/.test(e.event))
  const sp = summary?.props ?? {}
  const wordsShown = (Number(sp.clear_chunks) > 0) || (sp.first_transcript_ms != null) || (Number(sp.terms_count) > 0) || (Number(sp.transcript_chars) > 0)
  const seconds = Number(stop?.props?.duration_seconds ?? sp.duration_seconds ?? 0)
  const reason = stop?.props?.end_reason

  let error = false
  for (const e of events) {
    if (e.event === 'mic_permission_error' || e.event === 'native_session_start_failed') error = true
    if (e.event === 'native_session_error' || e.event === 'native_session_notice') {
      const code = e.props?.code
      if (FATAL_CODES.has(code) || NOTICE_CODES.has(code)) { if (!wordsShown) error = true }
      else unclassified.push(code ?? '(none)')
    }
  }
  if (reason && ERROR_REASONS.has(reason)) error = true
  if (error) return { bucket: 'error', seconds, unclassified }

  const chunks = Number(sp.silent_chunks || 0) + Number(sp.clear_chunks || 0) + Number(sp.unclear_chunks || 0)
  if (summary && !wordsShown && chunks > 0 && Number(sp.silent_chunks || 0) / chunks > 0.5) return { bucket: 'silent', seconds, unclassified }

  if (!stop || reason === 'page_unload') return { bucket: 'closed', seconds, unclassified }
  if (seconds >= SHORT_SECONDS || reason === 'max_length') return { bucket: 'real_use', seconds, unclassified }
  if (!reason) return { bucket: 'unknown', seconds, unclassified }
  if (USER_REASONS.has(reason)) return { bucket: wordsShown ? 'testing' : 'gave_up', seconds, unclassified }
  unclassified.push(`end_reason:${reason}`)
  return { bucket: 'unknown', seconds, unclassified }
}

// rows: [person, event, timestamp, propsJson] sorted by person then time.
// Splits each person's events at their recording_started events and keeps the first.
export function firstRecordings(rows) {
  const byPerson = new Map()
  for (const [person, event, ts, props] of rows) {
    if (!byPerson.has(person)) byPerson.set(person, [])
    byPerson.get(person).push({ event, ts, props: typeof props === 'string' ? JSON.parse(props || '{}') : (props ?? {}) })
  }
  const out = []
  for (const [person, evs] of byPerson) {
    const starts = evs.map((e, i) => (e.event === 'recording_started' ? i : -1)).filter(i => i >= 0)
    if (!starts.length) continue
    const from = starts[0], to = starts[1] ?? evs.length
    // A refused mic permission is logged just before recording_started.
    const before = evs.slice(0, from).filter(e => e.event === 'mic_permission_error' && Date.parse(evs[from].ts) - Date.parse(e.ts) < 60_000)
    out.push({ person, startedAt: evs[from].ts, events: [...before, ...evs.slice(from, to)] })
  }
  return out
}

function selfTest() {
  const ev = (event, props = {}) => ({ event, props })
  const cases = [
    ['mic refused', [ev('mic_permission_error'), ev('recording_started')], 'error'],
    ['fatal native code', [ev('recording_started'), ev('native_session_error', { code: 'engine_died' }), ev('recording_stopped', { duration_seconds: 30, end_reason: 'user_stop' })], 'error'],
    ['fatal code, but a lecture worked', [ev('recording_started'), ev('native_session_error', { code: 'other' }), ev('recording_stopped', { duration_seconds: 2951 }), ev('session_summary_shown', { first_transcript_ms: 17564 })], 'real_use'],
    ['notice but words shown', [ev('recording_started'), ev('native_session_notice', { code: 'mic_too_quiet' }), ev('recording_stopped', { duration_seconds: 40, end_reason: 'user_stop' }), ev('session_summary_shown', { clear_chunks: 3 })], 'testing'],
    ['notice and no words', [ev('recording_started'), ev('native_session_error', { code: 'system_audio_silent' }), ev('recording_stopped', { duration_seconds: 40, end_reason: 'user_stop' }), ev('session_summary_empty', { clear_chunks: 0, silent_chunks: 1 })], 'error'],
    ['auth expired stop', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 300, end_reason: 'auth_expired' })], 'error'],
    ['silent', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 50, end_reason: 'user_stop' }), ev('session_summary_empty', { silent_chunks: 9, clear_chunks: 0, unclear_chunks: 1 })], 'silent'],
    ['no stop event', [ev('recording_started')], 'closed'],
    ['tab closed', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 20, end_reason: 'page_unload' })], 'closed'],
    ['old stop, no reason', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 20 })], 'unknown'],
    ['tried it, worked', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 45, end_reason: 'user_stop' }), ev('session_summary_shown', { first_transcript_ms: 2100 })], 'testing'],
    ['tried it, nothing', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 45, end_reason: 'user_stop' }), ev('session_summary_empty', { clear_chunks: 0, silent_chunks: 0, unclear_chunks: 2 })], 'gave_up'],
    ['a real lecture', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 3000, end_reason: 'user_stop' })], 'real_use'],
    ['old real lecture', [ev('recording_started'), ev('recording_stopped', { duration_seconds: 3000 })], 'real_use'],
  ]
  let failed = 0
  for (const [name, events, want] of cases) {
    const got = classify(events).bucket
    if (got !== want) failed++
    console.log(`${got === want ? 'PASS' : 'FAIL'} ${name}: ${got}${got === want ? '' : ` (wanted ${want})`}`)
  }
  const unk = classify([ev('recording_started'), ev('native_session_error', { code: 'brand_new_code' })])
  const unkOk = unk.unclassified.includes('brand_new_code')
  if (!unkOk) failed++
  console.log(`${unkOk ? 'PASS' : 'FAIL'} unknown codes are reported, not dropped`)
  const split = firstRecordings([
    ['p1', 'recording_started', '2026-11-01T10:00:00Z', '{}'],
    ['p1', 'recording_stopped', '2026-11-01T10:00:30Z', '{"duration_seconds":30}'],
    ['p1', 'recording_started', '2026-11-02T10:00:00Z', '{}'],
    ['p1', 'recording_stopped', '2026-11-02T11:00:00Z', '{"duration_seconds":3600}'],
  ])
  const splitOk = split.length === 1 && split[0].events.length === 2 && classify(split[0].events).bucket === 'unknown'
  if (!splitOk) failed++
  console.log(`${splitOk ? 'PASS' : 'FAIL'} only the first recording per person is used`)
  if (failed) { console.log(`${failed} failed`); process.exit(1) }
}

function loadEnv() {
  const f = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env.local')
  if (!fs.existsSync(f)) return
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

async function live(since, until) {
  loadEnv()
  const key = process.env.POSTHOG_PERSONAL_API_KEY, project = process.env.POSTHOG_PROJECT_ID
  if (!key || !project) {
    console.error('Needs POSTHOG_PERSONAL_API_KEY and POSTHOG_PROJECT_ID in web/.env.local (PostHog: Settings > Personal API keys, read access to the project).')
    process.exit(1)
  }
  const host = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
  const names = ['recording_started', 'recording_stopped', 'mic_permission_error', 'native_session_error', 'native_session_notice', 'native_session_start_failed', 'session_summary_shown', 'session_summary_empty', 'session_summary_skipped', 'session_detection_failed']
  // One query: every event that matters, for people whose first recording_started is in the window.
  const query = `
    SELECT person_id, event, timestamp, properties
    FROM events
    WHERE event IN (${names.map(n => `'${n}'`).join(', ')})
      AND coalesce(person.properties.$internal_or_test_user, false) = false
      AND person_id IN (
        SELECT person_id FROM events WHERE event = 'recording_started'
        GROUP BY person_id
        HAVING min(timestamp) >= toDateTime('${since}') AND min(timestamp) < toDateTime('${until}')
      )
    ORDER BY person_id, timestamp
    LIMIT 100000`
  const res = await fetch(`${host}/api/projects/${project}/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query } }),
  })
  if (!res.ok) { console.error(`PostHog ${res.status}: ${(await res.text()).slice(0, 300)}`); process.exit(1) }
  const { results } = await res.json()
  report(firstRecordings(results), since, until)
}

export function report(recordings, since, until) {
  const all = Object.fromEntries(BUCKETS.map(b => [b, 0]))
  const short = Object.fromEntries(BUCKETS.map(b => [b, 0]))
  const unclassified = new Map()
  for (const r of recordings) {
    const c = classify(r.events)
    all[c.bucket]++
    if (c.seconds < SHORT_SECONDS) short[c.bucket]++
    for (const u of c.unclassified) unclassified.set(u, (unclassified.get(u) || 0) + 1)
  }
  const n = recordings.length, ns = Object.values(short).reduce((a, b) => a + b, 0)
  console.log(`First recordings by people whose first recording was ${since} to ${until}: ${n} (under 2 minutes: ${ns})`)
  console.log('bucket      all   under 2 min')
  for (const b of BUCKETS) console.log(`${b.padEnd(10)} ${String(all[b]).padStart(4)}   ${String(short[b]).padStart(4)}`)
  const failures = short.error + short.silent + short.gave_up
  console.log(`Under 2 minutes: ${failures} failed (error + silent + gave up), ${short.testing} were people trying it, ${short.closed} closed, ${short.unknown} unknown (before end_reason).`)
  if (unclassified.size) console.log('Unclassified codes:', Object.fromEntries(unclassified))
}

const argv = process.argv.slice(2)
const arg = name => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined }
if (argv.includes('--self-test')) selfTest()
else if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await live(arg('since') || '2026-09-20', arg('until') || new Date().toISOString().slice(0, 10))
}
