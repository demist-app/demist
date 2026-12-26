// Swaps the update emails send-whats-new.mjs scheduled for a corrected version,
// for exactly the people in growth/out/whats-new-sent.csv.
//
//   node growth/replace-whats-new.mjs          (dry run: who and what, sends nothing)
//   node growth/replace-whats-new.mjs --swap   (cancel each old one, then schedule the new one)
//
// Cancelling needs a Resend key with full access, in RESEND_FULL_KEY: the usual
// key can only send. Nobody gets a new email until their old one is confirmed
// cancelled. Safe to run again: it carries on from growth/out/whats-new-v2-sent.csv.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OUT, args, loadEnv, sleep } from './lib.mjs';
import { stopUrl } from './send-whats-new.mjs';

loadEnv();
const { createClient } = createRequire(new URL('../web/package.json', import.meta.url))('@supabase/supabase-js');
const env = Object.fromEntries(fs.readFileSync(new URL('../web/.env.local', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]));
const SWAP = !!args().swap, FULL = process.env.RESEND_FULL_KEY, SENDKEY = process.env.RESEND_API_KEY;
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const subject = 'What is new in your Demist account';
const text = (id) => `Hi,

I wanted to tell you what is new in your Demist account.

Every lecture now has its own page. Open History and choose a lecture. In the Windows app and on the website you can:
- change your notes, add your own lines, and save them as Word or PDF
- search across all your lectures
- add your timetable and keep track of deadlines
- ask a lecture a question, and see the lecturer's own words behind the answer
- make a quiz and flashcards from your notes
- read a shorter version, or your notes in Arabic, Spanish, French, Hindi or Mandarin
- make an exam sheet for a whole module

The last four are made automatically and can be wrong, so check anything important against your lecture. Each one has a daily limit.

Study groups are open too. Start one for a module, send the link to people on your course, and put your notes together in one place. You need to be 16 or over, and please only share notes you are allowed to share.

We also fixed recording an online lecture from a browser tab on the website, which was not working.

We updated our terms on 24 December and our privacy policy on 26 December to cover all this. The question, quiz, shorter version, language and exam sheet tools send your notes, or your question and that lecture's transcript, to OpenAI, and only when you press them. This includes the Windows app, which asks you first. When more than one person adds notes to a study group, OpenAI is also used to combine them. The details are here: https://www.demist.app/privacy

If something is confusing or broken, just reply. I read every one.

Shivam
Demist, by Graceful Minds

You are getting this once because you have a Demist account. Stop emails like this: ${stopUrl(id)}
`;

async function resend(key, method, url, body, extra = {}) {
  await sleep(600); // Resend allows a few requests a second.
  const res = await fetch(`https://api.resend.com${url}`, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...extra }, body: body && JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${url.split('/')[1]} ${res.status} ${json.message ?? ''}`);
  return json;
}

async function main() {
  if (/[\u2013\u2014]|\bAI\b/.test(subject + text('x').replace(/https?:\S+/g, ''))) throw new Error('wording check failed');
  if (SWAP && !(FULL && SENDKEY)) throw new Error('Missing RESEND_FULL_KEY or RESEND_API_KEY');
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => l.split(',')) : []);
  const log = path.join(OUT, 'whats-new-v2-sent.csv');
  const old = read(path.join(OUT, 'whats-new-sent.csv')).filter((r) => r[1] === 'scheduled'), done = new Set(read(log).map((r) => r[0]));
  const count = {}, add = (k) => { count[k] = (count[k] ?? 0) + 1; };
  for (const [id, , at, oldId] of old) {
    const short = id.slice(0, 8);
    if (done.has(id)) { add('already swapped'); continue; }
    const { data, error } = await sb.auth.admin.getUserById(id);
    if (error && error.status !== 404) throw new Error(`could not look up ${short}: ${error.message}`);
    const u = data?.user, off = !u?.email ? 'account gone' : u.user_metadata?.study_emails === false ? 'emails off' : null;
    if (!SWAP) { add(off ?? 'to swap'); continue; }
    if (Date.parse(at) - Date.now() < 10 * 60_000) throw new Error('too close to the sending time');
    try {
      let state = (await resend(FULL, 'GET', `/emails/${oldId}`)).last_event;
      if (state === 'scheduled') {
        await resend(FULL, 'POST', `/emails/${oldId}/cancel`);
        state = (await resend(FULL, 'GET', `/emails/${oldId}`)).last_event;
      }
      if (!/^cancell?ed$/.test(state)) { add(`old one is ${state}, left alone`); console.log(short, 'old one is', state); continue; }
      if (off) { add(`cancelled, no new one: ${off}`); fs.appendFileSync(log, `${id},not sent: ${off},,\n`); continue; }
      const sent = await resend(SENDKEY, 'POST', '/emails', { from: 'Shivam at Demist <hello@demist.app>', reply_to: 'hello@demist.app', to: [u.email], subject, text: text(id), scheduled_at: at, tags: [{ name: 'kind', value: 'whats_new' }], headers: { 'List-Unsubscribe': `<${stopUrl(id)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }, { 'Idempotency-Key': `whats_new_2026_12-v2-${id}` });
      fs.appendFileSync(log, `${id},scheduled,${at},${sent.id}\n`);
      const now = (await resend(FULL, 'GET', `/emails/${sent.id}`)).last_event;
      add(`swapped, new one is ${now}`);
    } catch (e) { add('failed, run again'); console.log(short, e.message); if (/ 40[13] /.test(e.message)) break; }
  }
  console.log(`${old.length} people:`, JSON.stringify(count));
  if (!SWAP) console.log(`\nSubject: ${subject}\n\n${text('ID').replace(/t=\S+/, 't=...')}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
