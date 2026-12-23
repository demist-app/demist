// Emails student creators picked by hand from growth/out/creators.csv.
//
//   node growth/send-creators.mjs                      (dry run: out/outbox/<date>-creators.md)
//   node growth/send-creators.mjs --send               (sends now)
//   node growth/send-creators.mjs --send --at 2027-01-04T09:00:00Z   (Resend holds them until then)
//   node growth/send-creators.mjs --only handle        (just one)
//
// Reads growth/out/creator-picks.json: [{ handle, platform, hi, email, opening }].
// Refuses an address that is not in creators.csv (so only addresses the
// creator published), one already in creators-sent.csv, or do-not-contact.txt.
import fs from 'node:fs';
import path from 'node:path';
import { OUT, args, ensureDir, loadEnv, toCsv, today, sleep } from './lib.mjs';

loadEnv();
const a = args();
const SEND = !!a.send;
const AT = typeof a.at === 'string' ? new Date(a.at) : null;
const FROM = process.env.OUTREACH_FROM || 'Shivam Chopra <shivam@demist.app>';
const REPLY_TO = process.env.OUTREACH_REPLY_TO || 'shivam@demist.app';
if (SEND && !process.env.RESEND_API_KEY) { console.error('Missing RESEND_API_KEY in growth/.env'); process.exit(1); }
if (AT && !(AT > new Date() && AT - Date.now() < 30 * 86_400_000)) { console.error('--at must be a time in the next 30 days'); process.exit(1); }

export function emailFor(p) {
  return {
    subject: `Demist and @${p.handle}: free Pro for you and your followers`,
    text: `Hi ${p.hi},

${p.opening}

I'm Shivam. I help make Demist, a lecture app from a UK charity called Graceful Minds. While the lecturer is talking, it writes the lecture down live and explains the hard words on screen. Afterwards it writes notes you can revise from. It runs in your laptop's browser, and there is a Windows app too.

I'd like to give you Demist Pro free to try in your own lectures. If you like it and want to share it:

- your followers get Pro free for 30 days through your own link
- you get 40% of whatever they pay, for as long as they pay (about £2 a month, or £8 a year, for each person)
- no script and no set number of posts, just #ad on anything you share

There's no upfront fee, and I'd rather say so now than waste your time. If you try it and don't like it, I'd still love to know why.

Want me to set up Pro for you? Just reply with the email you'd sign up with. You can look at it first here: https://demist.app

Shivam Chopra
Graceful Minds

I found this address in your ${p.platform} bio. If this isn't for you, reply "no" and I won't write again.
`,
  };
}

async function main() {
  const picks = JSON.parse(fs.readFileSync(path.join(OUT, 'creator-picks.json'), 'utf8')).filter((p) => !a.only || p.handle === a.only);
  const published = fs.readFileSync(path.join(OUT, 'creators.csv'), 'utf8').toLowerCase();
  const sentFile = path.join(OUT, 'creators-sent.csv');
  const already = fs.existsSync(sentFile) ? fs.readFileSync(sentFile, 'utf8').split('\n').filter((l) => /,(sent|scheduled),/.test(l)).join('\n').toLowerCase() : '';
  const dncFile = path.join(OUT, 'do-not-contact.txt');
  const dnc = new Set(fs.existsSync(dncFile) ? fs.readFileSync(dncFile, 'utf8').split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean) : []);

  let md = `# Creator emails ${today()} (${SEND ? 'SENT' : 'dry run'})\n\nFrom: ${FROM}\n\n`;
  let n = 0;
  for (const p of picks) {
    const to = p.email.toLowerCase();
    const skip = !published.includes(to) ? 'address not in creators.csv' : already.includes(to) ? 'already emailed' : dnc.has(to) ? 'do not contact' : '';
    if (skip) { console.log(`skipped @${p.handle}: ${skip}`); continue; }
    const { subject, text } = emailFor(p);
    if (/\u2014|\bAI\b/.test(subject + text)) throw new Error(`wording check failed for @${p.handle}`);
    md += `## @${p.handle} (${p.platform}) -> ${p.email}\nSubject: ${subject}\n\n${text}\n---\n\n`;
    n++;
    if (!SEND) continue;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `creator-${p.platform}-${p.handle}` },
      body: JSON.stringify({ from: FROM, to: [p.email], reply_to: REPLY_TO, subject, text, ...(AT ? { scheduled_at: AT.toISOString() } : {}) }),
    });
    const body = await res.text();
    const row = { date: new Date().toISOString(), handle: p.handle, platform: p.platform, to: p.email, status: res.ok ? (AT ? 'scheduled' : 'sent') : `error ${res.status}`, for: AT ? AT.toISOString() : '', id: res.ok ? JSON.parse(body).id : body.slice(0, 200) };
    fs.appendFileSync(sentFile, (fs.existsSync(sentFile) ? '' : `${Object.keys(row).join(',')}\n`) + toCsv([row], Object.keys(row)).split('\n').slice(1).join('\n'));
    console.log(`${row.status}: @${p.handle}`);
    await sleep(1500);
  }
  const file = path.join(ensureDir(path.join(OUT, 'outbox')), `${today()}-creators${SEND ? '-sent' : ''}.md`);
  fs.writeFileSync(file, md);
  console.log(`${n} emails ${SEND ? 'processed' : 'drafted (dry run)'} -> ${file}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
