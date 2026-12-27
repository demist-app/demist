// Transactional email, via Resend's REST API.
//
// Deliberately fetch() and not the `resend` npm package: the payload is one
// JSON POST, and adding a dependency to save six lines would mean an install
// step between "pull this branch" and "it deploys". Nothing here needs the SDK.
//
// Everything in this file is server-only - RESEND_API_KEY has no NEXT_PUBLIC_
// prefix, so importing it from a client component fails the build rather than
// leaking the key, which is the outcome we want.

import { PRO_PRICE_TEXT, priceChangeNote, NEXT_YEARLY_TEXT } from './pricing'
import { MS_STORE_URL } from './links'

const RESEND_ENDPOINT = 'https://api.resend.com/emails'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://demist.app'
// Must be an address on a domain verified in Resend, or every send 403s.
const FROM = process.env.WAITLIST_FROM ?? 'Demist <hello@demist.app>'
const REPLY_TO = process.env.WAITLIST_REPLY_TO ?? undefined

type SendResult = { ok: true; id: string | null } | { ok: false; error: string }

export async function sendEmail(opts: {
  to: string
  subject: string
  html: string
  text: string
  /** Tags Resend groups delivery stats by. Cheap, and worth having later. */
  tag?: string
  /** Extra headers, e.g. List-Unsubscribe (lib/emailPrefs.ts). */
  headers?: Record<string, string>
}): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { ok: false, error: 'RESEND_API_KEY is not set' }

  let res: Response
  try {
    res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: FROM,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
        ...(REPLY_TO ? { reply_to: REPLY_TO } : {}),
        ...(opts.tag ? { tags: [{ name: 'kind', value: opts.tag }] } : {}),
        ...(opts.headers ? { headers: opts.headers } : {}),
      }),
    })
  } catch (e) {
    // Network failure, not a rejection. The caller has to be able to tell the
    // difference: this one is worth retrying, a 422 is not.
    return { ok: false, error: `network: ${(e as Error).message}` }
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    return { ok: false, error: `resend ${res.status}: ${body.slice(0, 300)}` }
  }

  const json = (await res.json().catch(() => null)) as { id?: string } | null
  return { ok: true, id: json?.id ?? null }
}

// ── templates ───────────────────────────────────────────────────────────────
// Inline styles and a table shell, because that is what mail clients render.
// No CSS custom properties, no flexbox, no <style> block - Outlook drops all
// three. The palette is the app's (Graceful Minds, see globals.css), hardcoded.
// No logo image either: most clients block images until the reader allows
// them, so the brand is carried by the three-colour stripe and the wordmark.

const ACCENT = '#5B3F8F'
const INK = '#1E1433'
const MUTED = '#57506A'
const FAINT = '#857F96'
const PAGE_BG = '#F3F0F8'
const CARD_BG = '#FFFFFF'
const BORDER = '#E2DCEE'
const STRIPE = ['#5B3F8F', '#556EAE', '#2A777A']
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"

// Plum, periwinkle, teal: the infinity loop in the Graceful Minds logo.
const stripe = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${STRIPE.map(
  (c, i) => `<td height="4" bgcolor="${c}" style="height:4px;line-height:4px;font-size:0;background:${c};${i === 0 ? 'border-radius:16px 0 0 0;' : i === 2 ? 'border-radius:0 16px 0 0;' : ''}">&nbsp;</td>`,
).join('')}</tr></table>`

function shell(inner: string, preheader: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>Demist by Graceful Minds</title>
</head>
<body style="margin:0;padding:0;background:${PAGE_BG};">
<!-- Preheader: the grey line clients show next to the subject. Hidden in the
     body itself, otherwise it appears twice. -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE_BG};padding:32px 16px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background:${CARD_BG};border:1px solid ${BORDER};border-radius:16px;">
        <tr><td>${stripe}</td></tr>
        <tr>
          <td style="padding:28px 32px 36px 32px;font-family:${FONT};">
            <p style="margin:0 0 28px 0;font-size:16px;line-height:1.2;font-weight:700;color:${INK};">Demist<br><span style="font-size:11px;font-weight:500;color:${FAINT};">by Graceful Minds</span></p>
            ${inner}
          </td>
        </tr>
      </table>
      <p style="max-width:480px;margin:20px auto 0 auto;font-family:${FONT};font-size:12px;line-height:1.6;color:${FAINT};text-align:center;">
        <a href="${APP_URL}" style="color:${FAINT};text-decoration:underline;">demist.app</a> &middot; <a href="https://www.graceful-minds.org" style="color:${FAINT};text-decoration:underline;">graceful-minds.org</a>
      </p>
    </td>
  </tr>
</table>
</body>
</html>`
}

function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;">
  <tr><td bgcolor="${ACCENT}" style="border-radius:12px;background:${ACCENT};">
    <a href="${href}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px;">${label}</a>
  </td></tr>
</table>`
}

const H = (t: string) =>
  `<h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:700;color:${INK};">${t}</h1>`
const P = (t: string, extra = '') =>
  `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;color:${MUTED};${extra}">${t}</p>`

// A note that makes sense to someone who HAS found this email, unlike "check
// your spam folder" would (they're reading it - it's too late for that
// advice). What actually helps the people who never see the NEXT one: ask
// them to whitelist the address now, while they have it in front of them.
// The on-screen copy immediately after requesting a code/link is the real
// fix for people who never find the email at all - see login/page.tsx and
// the waitlist section in app/landing-client.tsx.
const JUNK_NOTE_HTML = P(
  `Add hello@demist.app to your contacts now, so the next one doesn&rsquo;t end up in spam.`,
  `font-size:13px;color:${FAINT};`,
)
const JUNK_NOTE_TEXT = 'Add hello@demist.app to your contacts now, so the next one doesn’t end up in spam.'

/** To the owner. Says nothing of what was written: it has not been read yet. */
export function newReviewEmail() {
  const url = 'https://www.demist.app/admin/reviews'
  return {
    subject: 'A new Demist review is waiting',
    html: shell(H('Someone has left a review') + P('It is not on the website yet. Read it, then approve or delete it.') + button(url, 'Read it'), 'It is waiting for you to approve.'),
    text: `Someone has left a review. It is not on the website yet. Read it, then approve or delete it: ${url}`,
  }
}

export function verificationEmail(confirmUrl: string) {
  return {
    subject: 'Confirm your place on the Demist Pro waitlist',
    html: shell(
      H('One click and you&rsquo;re on the list') +
        P('Someone entered this address for the Demist Pro waitlist. Confirm it was you and your place is saved.') +
        button(confirmUrl, 'Confirm my email') +
        P(
          `This link works for 7 days. If you didn&rsquo;t ask for this, just ignore it. Nothing has been added and we won&rsquo;t email you again.`,
          `font-size:13px;color:${FAINT};`,
        ) +
        JUNK_NOTE_HTML +
        P(
          `Button not working? Paste this into your browser:<br><a href="${confirmUrl}" style="color:${ACCENT};word-break:break-all;">${confirmUrl}</a>`,
          `font-size:12px;color:${FAINT};margin-bottom:0;`,
        ),
      'Confirm your email to save your place on the Demist Pro waitlist.',
    ),
    text: [
      'One click and you’re on the list',
      '',
      'Someone entered this address for the Demist Pro waitlist. Confirm it was you and your place is saved:',
      '',
      confirmUrl,
      '',
      'This link works for 7 days. If you didn’t ask for this, just ignore it. Nothing has been added and we won’t email you again.',
      '',
      JUNK_NOTE_TEXT,
      '',
      APP_URL,
    ].join('\n'),
  }
}

export function welcomeEmail() {
  return {
    subject: 'You’re on the Demist Pro waitlist',
    html: shell(
      H('You&rsquo;re in') +
        P('Your email is confirmed and your place on the Demist Pro waitlist is saved. We&rsquo;ll email you once, when Pro is ready. No newsletter, no drip campaign.') +
        P('<strong style="color:' + INK + ';">What Pro adds:</strong> longer lectures, unlimited flashcard exports, and priority on new features.') +
        P(`In the meantime, Demist is free and works today, in your browser or as a <a href="${MS_STORE_URL}" style="color:${ACCENT};">Windows app on the Microsoft Store</a>.`) +
        button(APP_URL, 'Open Demist') +
        JUNK_NOTE_HTML +
        P(
          'Changed your mind? Reply to this email and we&rsquo;ll take you off the list.',
          `font-size:13px;color:${FAINT};margin-bottom:0;`,
        ),
      'Your place is saved. We’ll email you once, when Pro is ready.',
    ),
    text: [
      'You’re in',
      '',
      'Your email is confirmed and your place on the Demist Pro waitlist is saved. We’ll email you once, when Pro is ready. No newsletter, no drip campaign.',
      '',
      'What Pro adds: longer lectures, unlimited flashcard exports, and priority on new features.',
      '',
      'In the meantime, Demist is free and works today. In your browser:',
      APP_URL,
      '',
      'Or as a Windows app on the Microsoft Store:',
      MS_STORE_URL,
      '',
      JUNK_NOTE_TEXT,
      '',
      'Changed your mind? Reply to this email and we’ll take you off the list.',
    ].join('\n'),
  }
}

// The one email the waitlist welcome message explicitly promised
// ("we'll email you once, when Pro is ready. No newsletter, no drip
// campaign.") - sent once, to the waitlist and to everyone with a Demist
// account, when PRO_LIVE actually flips true. Two variants because the
// waitlist already has their free month; existing users don't and are
// being asked to actually pay.
export function proLaunchedEmail(monthlyPriceText: string | null, onWaitlist: boolean) {
  const priceLine = monthlyPriceText ? ` Plans start at ${monthlyPriceText}/month.` : ''
  return {
    subject: 'Demist Pro is here',
    html: shell(
      H('Demist Pro is live') +
        P(
          onWaitlist
            ? 'You were on the waitlist, so your free month of Pro is already active on your account - nothing to do, nothing to pay yet.'
            : `Unlimited session history, unlimited session summaries, and Anki export.${priceLine} Everything you already use stays free, same as always.`,
        ) +
        button(`${APP_URL}/profile`, onWaitlist ? 'See your Pro account' : 'Upgrade to Pro') +
        P(
          'This is the one email we said we’d send. No newsletter, no drip campaign.',
          `font-size:13px;color:${FAINT};margin-bottom:0;`,
        ),
      onWaitlist ? 'Your free month is already active.' : 'Unlimited history, summaries, and Anki export.',
    ),
    text: [
      'Demist Pro is live',
      '',
      onWaitlist
        ? 'You were on the waitlist, so your free month of Pro is already active on your account - nothing to do, nothing to pay yet.'
        : `Unlimited session history, unlimited session summaries, and Anki export.${priceLine} Everything you already use stays free, same as always.`,
      '',
      `${APP_URL}/profile`,
      '',
      'This is the one email we said we’d send. No newsletter, no drip campaign.',
    ].join('\n'),
  }
}

// ── Pro expiry (web/app/api/cron/pro-expiry) ────────────────────────────────
// Three stages around the day a trial or comped month ends. Every line is
// about THEIR account: their own counts, what changes, the date. No claims
// about other students, no urgency that is not real. Live since 2026-11-24.

import type { ExpiryStage } from './proExpiryStage'
export type { ExpiryStage }

export interface ExpiryEmailData {
  stage: ExpiryStage
  source: 'comped' | 'trial'
  endDate: string          // already formatted, e.g. "Sat 11 Oct"
  sessions: number
  terms: number
  locked: number           // lectures older than the free history window
  historyDays: number
  endsToday: boolean       // minus1 can land on the last day itself
  unsubUrl: string
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function proExpiryEmail(d: ExpiryEmailData) {
  const kind = d.source === 'trial' ? 'free Pro trial' : 'free month of Pro'
  const link = `${APP_URL}/dashboard?upgrade=pro_expiry&via=email_${d.stage}`
  const have = `You have ${plural(d.sessions, 'lecture', 'lectures')}${d.terms > 0 ? ` and ${plural(d.terms, 'word', 'words')}` : ''} in Demist.`
  const when = d.endsToday ? 'today' : 'tomorrow'
  const lockLine = d.locked > 0
    ? `${d.locked === d.sessions ? 'All of them are' : `${d.locked} of those lectures are`} older than ${d.historyDays} days, so they will lock when it ends.`
    : `When it ends, the free plan keeps the last ${d.historyDays} days, so older lectures lock. By the end of term that is most of them.`
  const staysFree = 'Nothing is deleted, and live definitions, your glossary, your flashcards and lecture notes for 3 lectures a month stay free either way.'
  const price = `Pro is ${PRO_PRICE_TEXT.monthly} a month, or ${PRO_PRICE_TEXT.yearly} a year.${priceChangeNote()}`
  // Notes are the main reason to pay since 2026-11-24, and these emails go to
  // the people deciding whether to.
  const notes = "Pro also writes full lecture notes after every lecture, with deadlines and exam hints in your lecturer's own words."

  let subject: string, heading: string, paras: string[], cta: string, preheader: string
  if (d.stage === 'minus7') {
    subject = `Your ${kind} ends on ${d.endDate}`
    heading = `Your ${kind} ends on ${d.endDate}`
    paras = [have, lockLine, notes, staysFree, `If you want your whole term kept for revision, with notes for every lecture, ${price}`]
    cta = 'Keep Pro'
    preheader = d.locked > 0 ? `${plural(d.locked, 'lecture', 'lectures')} will lock when it ends.` : 'What changes, and what stays free.'
  } else if (d.stage === 'minus1') {
    subject = `Your ${kind} ends ${when}`
    heading = `Your ${kind} ends ${when}`
    paras = [
      d.locked > 0
        ? `${plural(d.locked, 'lecture', 'lectures')} will lock when it does. ${staysFree}`
        : `After ${when}, lectures older than ${d.historyDays} days lock. ${staysFree}`,
      `${notes} ${price}`,
    ]
    cta = 'Keep Pro'
    preheader = 'A last reminder, then nothing more about it.'
  } else {
    subject = 'You are on the free plan now'
    heading = d.locked > 0 ? `${plural(d.locked, 'lecture is', 'lectures are')} now locked` : 'You are on the free plan now'
    paras = [
      `Your ${kind} has ended. ${d.locked > 0 ? 'Those lectures have not been deleted: they are still in your history, locked, and Pro unlocks all of them straight away.' : `From now on, lectures older than ${d.historyDays} days lock. Nothing is deleted.`}`,
      'Live definitions, your glossary, your flashcards and lecture notes for 3 lectures a month are still free.',
      `${notes} ${price}`,
    ]
    cta = d.locked > 0 ? 'Unlock them' : 'Get Pro'
    preheader = d.locked > 0 ? 'Nothing has been deleted.' : 'What changed today.'
  }

  const footer = 'You are getting this because your Demist Pro ends on a set date. This is about your account, not a newsletter.'
  return {
    subject,
    html: shell(
      H(heading) + paras.map(p => P(p)).join('') + button(link, cta)
        + stopLine(d.unsubUrl, footer),
      preheader,
    ),
    text: [heading, '', ...paras.flatMap(p => [p, '']), `${cta}: ${link}`, '', `${footer} Stop these emails: ${d.unsubUrl}`].join('\n'),
  }
}

// ── Study emails (2026-11-18) ────────────────────────────────────────────────
// Both carry a signed one-click way to stop them (lib/emailPrefs.ts), in the
// footer and as List-Unsubscribe headers. Customer-facing: never the word
// "AI", never an em dash, nothing that claims to treat or improve anything.

const stopLine = (unsubUrl: string, why: string) =>
  P(`${why} <a href="${unsubUrl}" style="color:${FAINT};text-decoration:underline;">Stop these emails</a>.`, `font-size:13px;color:${FAINT};margin-bottom:0;`)

// Sent once, to people whose free trial ended after they had recorded at
// least one lecture (app/api/cron/winback). Most of them tried Demist when
// desktop term detection found almost nothing (fixed in 1.0.9 and 1.0.10).
export function winbackEmail(d: { sessions: number; unsubUrl: string }) {
  const tried = d.sessions === 1 ? 'a lecture' : `${d.sessions} lectures`
  const subject = 'Demist is a lot better than when you tried it'
  const heading = 'A lot has changed since you tried Demist'
  const intro = `You recorded ${tried} with Demist a few weeks ago. We have improved it a lot since then, and I wanted to tell you what is new.`
  const points = [
    'It now finds and explains far more of the words in your lectures, in every subject, not only science.',
    'My Space: a calm place to plan your day, find what helps when everything feels like too much, and keep words that help you.',
    'An iPhone app, so you can record with your phone on the desk.',
  ]
  const kept = 'Your words and flashcards are still in your account.'
  const link = `${APP_URL}/dashboard?via=email_winback`
  const footer = 'We will only send this once.'
  const list = `<ul style="margin:0 0 16px 0;padding-left:20px;font-size:15px;line-height:1.65;color:${MUTED};">${points.map(p => `<li style="margin-bottom:6px;">${p}</li>`).join('')}</ul>`
  return {
    subject,
    html: shell(H(heading) + P(intro) + list + P(kept) + button(link, 'Open Demist') + P('Shivam, Demist') + stopLine(d.unsubUrl, footer), 'What is new since you last used it.'),
    text: [heading, '', intro, '', ...points.map(p => `- ${p}`), '', kept, '', `Open Demist: ${link}`, '', 'Shivam, Demist', '', `${footer} Stop these emails: ${d.unsubUrl}`].join('\n'),
  }
}

// At most every few days, and only when flashcards are due
// (app/api/cron/study-reminders).
export function studyReminderEmail(d: { due: number; subject: string | null; unsubUrl: string }) {
  const words = d.due === 1 ? 'one word' : `${d.due} words`
  // The subject is whatever the student typed, so it is escaped for the HTML
  // and trimmed so a long course name cannot swamp the subject line.
  const name = d.subject?.trim().slice(0, 60) || null
  const from = name ? ` from ${name}` : ''
  const fromHtml = name ? ` from ${name.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))}` : ''
  const subject = `You have ${words}${from} to revise`
  const heading = `You have ${words} to revise`
  const body = (f: string) => `Your flashcards${f} are ready. A few minutes now is enough to go through them.`
  const link = `${APP_URL}/flashcards?via=email_reminder`
  const why = 'We send this at most every few days, and only when you have words to revise.'
  return {
    subject,
    html: shell(H(heading) + P(body(fromHtml)) + button(link, 'Revise now') + stopLine(d.unsubUrl, why), `${words}${fromHtml} ready to revise.`),
    text: [heading, '', body(from), '', `Revise now: ${link}`, '', `${why} Stop these emails: ${d.unsubUrl}`].join('\n'),
  }
}

// ── Offer emails (2026-12-27) ────────────────────────────────────────────────
// Only for people who agreed to them (app/api/cron/offers). The link opens the
// Pro screen, which shows the same offer and the price in their own currency.

const OFFER_WHY = 'You get these because you agreed to offers from Demist. At most one a week.'
const offerMail = (d: { subject: string; heading: string; paras: string[]; cta: string; link: string; unsubUrl: string }) => ({
  subject: d.subject,
  html: shell(H(d.heading) + d.paras.map(p => P(p)).join('') + button(d.link.replace(/&/g, '&amp;'), d.cta) + stopLine(d.unsubUrl.replace(/&/g, '&amp;'), OFFER_WHY), d.paras[0]),
  text: [d.heading, '', ...d.paras.flatMap(p => [p, '']), `${d.cta}: ${d.link}`, '', `${OFFER_WHY} Stop these emails: ${d.unsubUrl}`].join('\n'),
})

export function proOfferEmail(d: { kind: 'bonus_month' | 'month_10'; ends: Date; unsubUrl: string }) {
  const ends = d.ends.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/London' }).replace(',', '')
  return d.kind === 'bonus_month'
    ? offerMail({
      subject: 'A free month of Demist Pro when you get a year',
      heading: 'A free month, for using Demist so much',
      paras: [
        'You have recorded at least five lectures with Demist. If you get a year of Pro, we add an extra month free, so you pay again in 13 months.',
        'Pro writes notes for every lecture and keeps every lecture you record.',
        `The offer ends on ${ends}. A year renews each year until you cancel, which you can do from your profile at any time.`,
      ],
      cta: 'See the offer', link: `${APP_URL}/dashboard?upgrade=offer_bonus_month&via=email_offer`, unsubUrl: d.unsubUrl,
    })
    : offerMail({
      subject: '10% off your first month of Demist Pro',
      heading: '10% off your first month of Pro',
      paras: [
        'You had a look at Demist Pro but did not finish. If you still want it, your first month is 10% off.',
        'Pro writes notes for every lecture and keeps every lecture you record.',
        `The offer ends on ${ends}. After the first month it is the normal monthly price until you cancel, which you can do from your profile at any time.`,
      ],
      cta: 'See the offer', link: `${APP_URL}/dashboard?upgrade=offer_month_10&via=email_offer`, unsubUrl: d.unsubUrl,
    })
}

export function foundersEmail(d: { last: boolean; unsubUrl: string }) {
  const now = PRO_PRICE_TEXT.yearly
  return offerMail({
    subject: d.last ? `Last days: Demist Pro is ${now} a year until 31 January` : `Demist Pro is ${now} a year until 31 January`,
    heading: d.last ? 'The founders’ price ends on 31 January' : `Founders’ price: ${now} a year`,
    paras: [
      `Demist Pro is ${now} a year until 31 January. After that it is ${NEXT_YEARLY_TEXT} a year for new customers.`,
      `If you join before then, yours stays at ${now} when it renews. You can cancel from your profile at any time.`,
      'Pro writes notes for every lecture and keeps every lecture you record. The free plan is not changing.',
    ],
    cta: 'See Demist Pro', link: `${APP_URL}/dashboard?upgrade=founders&via=${d.last ? 'email_founders_last' : 'email_founders'}`, unsubUrl: d.unsubUrl,
  })
}
