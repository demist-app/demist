// One update to people who pay for Demist or have used it a lot lately: what
// opened on 2026-12-24, and that the privacy policy and terms changed.
//
//   node growth/send-whats-new.mjs                                   (dry run)
//   node growth/send-whats-new.mjs --send --at 2026-12-28T10:00:00Z  (Resend holds them)
//
// The privacy policy says we send no marketing, so this says what changed and
// offers nothing for sale. Skips internal accounts, guests, anyone who turned
// emails off, anyone not known to be 18 to 80, and anyone already sent it
// (whats_new_2026_12 in the auth metadata, set BEFORE the email goes).
import fs from 'node:fs';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { OUT, args, ensureDir, loadEnv, sleep } from './lib.mjs';

loadEnv();
const { createClient } = createRequire(new URL('../web/package.json', import.meta.url))('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(new URL('../web/.env.local', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]));
const a = args(), SEND = !!a.send, AT = typeof a.at === 'string' ? new Date(a.at) : null, MARK = 'whats_new_2026_12';
if (SEND && !process.env.RESEND_API_KEY) throw new Error('Missing RESEND_API_KEY');
if (SEND && !(AT > new Date() && AT - Date.now() < 30 * 86_400_000)) throw new Error('--at must be a time in the next 30 days');

const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const must = (r) => { if (r.error) throw new Error(r.error.code ?? r.error.message); return r.data; };
// Same signature as web/lib/emailPrefs.ts.
export const stopUrl = (id) => `https://www.demist.app/api/email/unsubscribe?u=${encodeURIComponent(id)}&t=${createHmac('sha256', env.SUPABASE_SERVICE_ROLE_KEY).update(`demist-study-emails-off:${id}`).digest('base64url').slice(0, 32)}`;

const subject = 'What is new in your Demist account';
const text = (id) => `Hi,

I wanted to tell you what is new in your Demist account.

Every lecture now has its own page. Open History and choose a lecture. In the Windows app and on the website you can:
- change your notes, add your own lines, and save them as Word or PDF
- search across all your lectures
- add your timetable and keep track of deadlines

On the website, demist.app, you can also:
- ask a lecture a question, and see the lecturer's own words behind the answer
- make a quiz and flashcards from your notes
- read a shorter version, or your notes in Arabic, Spanish, French, Hindi or Mandarin
- make an exam sheet for a whole module

These are made automatically and can be wrong, so check anything important against your lecture. Each one has a daily limit.

We also fixed recording an online lecture from a browser tab on the website, which was not working.

We updated our privacy policy and terms on 24 December to cover all this. The website tools send your notes, or that lecture's transcript, to OpenAI, and only when you press them. The details are here: https://www.demist.app/privacy

If something is confusing or broken, just reply. I read every one.

Shivam
Demist, by Graceful Minds

You are getting this once because you have a Demist account. Stop emails like this: ${stopUrl(id)}
`;

async function main() {
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString(), now = Date.now();
  const users = [];
  for (let page = 1; ; page++) { const { users: u } = must(await sb.auth.admin.listUsers({ page, perPage: 1000 })); users.push(...u); if (u.length < 1000) break; }
  const [subs, sessions, profiles] = await Promise.all([
    sb.from('subscriptions').select('user_id, plan, stripe_subscription_id, current_period_end').eq('plan', 'pro').not('stripe_subscription_id', 'is', null).then(must),
    sb.from('sessions').select('user_id, started_at, ended_at').gte('started_at', since).not('ended_at', 'is', null).limit(1000).then(must),
    sb.from('profiles').select('id, is_internal, date_of_birth').limit(1000).then(must),
  ]);
  if (sessions.length === 1000 || profiles.length === 1000) throw new Error('more than one page of rows: add paging');
  const pays = new Set(subs.filter((s) => !s.current_period_end || Date.parse(s.current_period_end) > now).map((s) => s.user_id));
  const lectures = {};
  for (const s of sessions) if (Date.parse(s.ended_at) - Date.parse(s.started_at) > 300_000) lectures[s.user_id] = (lectures[s.user_id] ?? 0) + 1;
  const prof = new Map(profiles.map((p) => [p.id, p])), skipped = {}, list = [];
  for (const u of users) {
    if (!pays.has(u.id) && !(lectures[u.id] >= 2)) continue;
    const p = prof.get(u.id), age = p?.date_of_birth ? (now - Date.parse(p.date_of_birth)) / 31_557_600_000 : null;
    const why = p?.is_internal ? 'internal' : !u.email || u.is_anonymous ? 'no address' : !(age >= 18 && age < 80) ? 'not known to be 18+' : u.user_metadata?.study_emails === false ? 'emails off' : u.user_metadata?.[MARK] ? 'already sent' : null;
    if (why) { skipped[why] = (skipped[why] ?? 0) + 1; continue; }
    list.push({ u, pays: pays.has(u.id) });
  }
  if (/[\u2013\u2014]|\bAI\b/.test(subject + text('x').replace(/https?:\S+/g, ''))) throw new Error('wording check failed');
  console.log(`${list.length} people (${list.filter((x) => x.pays).length} paying). Skipped:`, JSON.stringify(skipped));
  if (!SEND) { console.log(`\nSubject: ${subject}\n\n${text('ID').replace(/t=\S+/, 't=...')}`); return; }
  const log = path.join(ensureDir(OUT), 'whats-new-sent.csv');
  for (const { u } of list) {
    must(await sb.auth.admin.updateUserById(u.id, { user_metadata: { ...u.user_metadata, [MARK]: new Date().toISOString() } }));
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `${MARK}-${u.id}` },
      body: JSON.stringify({ from: 'Shivam at Demist <hello@demist.app>', reply_to: 'hello@demist.app', to: [u.email], subject, text: text(u.id), scheduled_at: AT.toISOString(), tags: [{ name: 'kind', value: 'whats_new' }], headers: { 'List-Unsubscribe': `<${stopUrl(u.id)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }),
    });
    const body = await res.json().catch(() => ({}));
    fs.appendFileSync(log, `${u.id},${res.ok ? 'scheduled' : `error ${res.status}`},${AT.toISOString()},${body.id ?? ''}\n`);
    console.log(u.id.slice(0, 8), res.ok ? 'scheduled' : `error ${res.status} ${body.message ?? ''}`);
    if (!res.ok) must(await sb.auth.admin.updateUserById(u.id, { user_metadata: { ...u.user_metadata, [MARK]: null } }));
    await sleep(700);
  }
}
if (process.argv[1]?.endsWith('send-whats-new.mjs')) main().catch((e) => { console.error(e.message); process.exit(1); });
