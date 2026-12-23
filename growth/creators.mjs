// Finds student creators worth contacting and ranks them.
//
//   node growth/creators.mjs                 (uses pages saved in the last 14 days, fetches the rest)
//   node growth/creators.mjs --max-pages 150 --refresh
//
// Source: Modash's free public "find influencers" pages, which list each
// creator's followers, usual views, dates of recent posts, audience countries
// and channel description. Nothing is read from TikTok, Instagram or YouTube.
// An email is only ever kept when the creator published it in their own bio.
//
// Output: growth/out/creators.csv, best first. A person still has to look at
// each profile before anything is sent (growth/send-creators.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { OUT, args, ensureDir, fetchText, allowed, pool, toCsv, sleep } from './lib.mjs';

const a = args();
const BASE = 'https://www.modash.io/find-influencers';
const CACHE = path.join(OUT, 'creators-cache');
const MAX_PAGES = Number(a['max-pages'] || 160);
const MIN_FOLLOWERS = Number(a.min || 2000);
const MAX_FOLLOWERS = Number(a.max || 150000);
const RECENT_DAYS = Number(a.days || 75); // the source data is itself a few weeks old
const COUNTRIES = ['united-kingdom', 'united-states', 'canada', 'australia', 'ireland', 'new-zealand'];
const TOPICS = ['student', 'productivity', 'deaf', 'science', 'math', 'health', 'female', 'male', 'dental', 'medical', 'nurse', 'education'];
const ENGLISH = new Set(['GB', 'US', 'CA', 'AU', 'IE', 'NZ']);

// Instagram pages have no platform in the address: /united-kingdom/student.
const PREFIXES = ['', 'youtube/', 'tiktok/'];
const SEEDS = PREFIXES.flatMap((p) => [
  `${BASE}/${p}student`, `${BASE}/${p}student/female`, `${BASE}/${p}student/male`, `${BASE}/${p}productivity/female`, `${BASE}/${p}productivity/male`,
  ...COUNTRIES.flatMap((c) => [`${BASE}/${p}${c}`, ...TOPICS.map((t) => `${BASE}/${p}${c}/${t}`)]),
]);
function partsOf(url) {
  const parts = url.slice(BASE.length + 1).split('/');
  const platform = ['youtube', 'tiktok'].includes(parts[0]) ? parts.shift() : 'instagram';
  return { platform, country: parts[0], rest: parts.slice(1) };
}

// Page data arrives as Astro props, where every value is wrapped: [0, value]
// for plain values and objects, [1, [...]] for lists.
function unwrap(v) {
  if (!Array.isArray(v)) return v;
  return v[0] === 1 ? v[1].map(unwrap) : unwrapObject(v[1]);
}
function unwrapObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrap(x)])) : v;
}
function findCreators(x) {
  if (Array.isArray(x)) {
    if (x[0]?.username) return x;
    for (const y of x) { const r = findCreators(y); if (r) return r; }
  } else if (x && typeof x === 'object') {
    for (const y of Object.values(x)) { const r = findCreators(y); if (r) return r; }
  }
  return null;
}
export function parsePage(html) {
  const out = [];
  for (const m of html.matchAll(/<astro-island[^>]*props="([^"]*)"/g)) {
    const raw = m[1].replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    try { out.push(...(findCreators(unwrapObject(JSON.parse(raw))) || [])); } catch { /* not a creator list */ }
  }
  return out;
}

// Has to read as "I am a student", not just mention a college or productivity.
const UNI = /\b((bio)?med(ical|ic|icine)? (student|school)|medic\b|(student|trainee) (nurse|midwife|doctor|paramedic|teacher)|(nursing|midwifery|law|dental|dentistry|vet|veterinary|pharmacy|engineering|psychology|biology|chemistry|physics|maths|history|english|architecture|business|cs|computer science|stem|grad|graduate|postgrad|international|uni|university|college|masters?|phd|doctoral|undergrad|disabled|deaf|mature)[ -]students?|law school|dental school|undergrad(uate)?|ph\.?d\b|studytube|studytok|pre-?med|(first|second|third|final|fourth|1st|2nd|3rd|4th)[- ]year|student (at|in|life|vlog\w*)|(a|full[- ]time) student|studying (at|in|medicine|law|nursing|psychology)|(b\.?sc|m\.?sc|ll\.?b)\b|class of 20(2[6-9]|3\d)|uni content|study (vlogs?|tips|with me|motivation))/i;
const UNI_TAG = /#(unistudent|universitystudent|uni|unilife|college(student|life|tips)s?|collegestudents|medstudent|medschool|nursingstudent|studentnurse|lawstudent|lawschool|studytok|gradschool|phd\w*)\b/i;
const STUDY = /\b(study|studying|studies|lectures?|notes|revision|exams?|adhd|autis\w*|dyslexi\w*|neurodiver\w*|deaf|hard of hearing)\b/i;
// Anyone who may still be at school is dropped outright, never contacted.
const SCHOOL = /\b(gcses?|a[- ]?levels?|sixth[- ]?form|high ?school|secondary school|year (7|8|9|10|11|12|13)\b|class (9|10|11|12)|grade (9|10|11|12)|neet|jee|1[0-7] ?(yrs?|years?|y\/?o)( old)?|(i'?m|am|age[d:]?) 1[0-7]\b)/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

const median = (xs) => { const s = [...xs].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

export function judge(c, platform, now = Date.now()) {
  const bio = c.bio || '';
  const titles = (c.popularPosts || []).map((p) => p.title || '');
  const text = `${c.fullName || ''} ${bio}`;
  const dates = (c.engagementForRecentPosts || []).map((p) => Date.parse(`${p[0]} UTC`)).filter(Boolean);
  const last = dates.length ? Math.max(...dates) : 0;
  const daysAgo = last ? Math.round((now - last) / 86_400_000) : null;
  const english = (c.audienceCountries || []).filter((x) => ENGLISH.has(x.code)).reduce((s, x) => s + x.weight, 0);
  const growth = c.followersOverTime || [];
  const grew = growth.length > 1 ? growth.at(-1).value / growth[0].value - 1 : 0;
  const uniWord = text.match(UNI)?.[0] || titles.join(' ').match(UNI_TAG)?.[0] || '';
  const reasons = [];
  if (SCHOOL.test(text)) reasons.push('may be at school');
  if (!uniWord) reasons.push('no sign of being a student');
  if (c.followers < MIN_FOLLOWERS || c.followers > MAX_FOLLOWERS) reasons.push('wrong size');
  if (daysAgo == null || daysAgo > RECENT_DAYS) reasons.push('not posting lately');
  const views = c.averageViews || c.averageReelPlays || 0;
  const score = (UNI.test(text) ? 30 : uniWord ? 12 : 0) + (STUDY.test(text) ? 15 : 0)
    + Math.min(20, (views / Math.max(1, c.followers)) * 40) + Math.min(10, Math.log10(Math.max(1, views)) * 2.5)
    + english * 15 + Math.max(-5, Math.min(10, grew * 40));
  return {
    score: Math.round(score), platform, handle: c.username, name: c.fullName, followers: c.followers, usual_views: views,
    engagement: `${((c.engagementRate || 0) * 100).toFixed(1)}%`, growth_6m: `${Math.round(grew * 100)}%`, last_post_days_ago: daysAgo,
    english_audience: `${Math.round(english * 100)}%`, location: c.location, emails: [...new Set(bio.match(EMAIL) || [])],
    why: uniWord, check_age: SCHOOL.test(titles.join(' ')) ? 'school videos: check they are 18+' : '', url: c.url, bio: bio.replace(/\s+/g, ' ').trim(), top_posts: titles.slice(0, 3), dropped: reasons,
    median_likes: median((c.engagementForRecentPosts || []).map((p) => p[1] || 0)),
  };
}

const fileFor = (url) => path.join(CACHE, `${url.slice(BASE.length + 1).replace(/\//g, '_')}.json`);
async function load(url) {
  const f = fileFor(url);
  if (!a.refresh && fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs < 14 * 86_400_000) return JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!(await allowed(url))) return { creators: [], links: [] };
  const res = await fetchText(url, { timeout: 25000 });
  await sleep(400);
  if (res.status !== 200 && res.status !== 404) { console.log(`  ${res.status || res.error} ${url}`); return { creators: [], links: [] }; }
  const page = {
    creators: res.status === 200 ? parsePage(res.text) : [],
    links: res.status === 200 ? [...new Set([...res.text.matchAll(/find-influencers\/([a-z][a-z0-9-]*\/[a-z0-9/-]+)/g)].map((m) => `${BASE}/${m[1]}`))] : [],
  };
  fs.writeFileSync(f, JSON.stringify(page));
  return page;
}

async function main() {
  ensureDir(CACHE);
  const first = await pool(SEEDS, 5, load);
  // City pages in English-speaking countries: mostly other people, but
  // students who are not listed under "student" turn up there.
  const cities = [...new Set(first.flatMap((p) => p?.links || []))].filter((u) => {
    const { country, rest } = partsOf(u);
    return COUNTRIES.includes(country) && rest.length && !SEEDS.includes(u) && (rest.length === 2 || a.cities);
  });
  const extra = cities.slice(0, Math.max(0, MAX_PAGES - SEEDS.length));
  const second = await pool(extra, 5, load);
  const seen = new Map();
  [...SEEDS, ...extra].forEach((url, i) => {
    const { platform } = partsOf(url);
    for (const c of ([...first, ...second][i]?.creators || [])) seen.set(`${platform}:${c.username.toLowerCase()}`, judge(c, platform));
  });
  const all = [...seen.values()];
  const good = all.filter((c) => !c.dropped.length).sort((x, y) => Number(!!y.emails.length) - Number(!!x.emails.length) || y.score - x.score);
  const cols = ['score', 'platform', 'handle', 'name', 'followers', 'usual_views', 'median_likes', 'engagement', 'growth_6m', 'last_post_days_ago', 'english_audience', 'location', 'emails', 'why', 'check_age', 'url', 'top_posts', 'bio'];
  fs.writeFileSync(path.join(OUT, 'creators.csv'), toCsv(good, cols));
  const count = (r) => all.filter((c) => c.dropped.includes(r)).length;
  console.log(`${all.length} creators read. Dropped: ${['may be at school', 'no sign of being a student', 'wrong size', 'not posting lately'].map((r) => `${count(r)} ${r}`).join(', ')}.`);
  console.log(`${good.length} left, ${good.filter((c) => c.emails.length).length} with a published email -> ${path.join(OUT, 'creators.csv')}`);
  if (a.print) for (const c of good) console.log(`\n${c.score} ${c.platform} @${c.handle} ${c.followers} views:${c.usual_views} last:${c.last_post_days_ago}d en:${c.english_audience} ${c.location} [${c.emails}] ${c.check_age} (${c.why}) ${c.url}\n  ${c.bio.slice(0, 330)}\n  posts: ${c.top_posts.join(' | ').slice(0, 220)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
