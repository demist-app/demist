// GENERATED from web/lib/emailTypo.ts by scripts/sync-shared.mjs. Do not edit here.
// "Did you mean name@gmail.com?" for a mistyped email domain. A code sent to a
// wrong address goes nowhere and leaves a dead account (seen 2026-12-28).
// Only ever a suggestion: a university or company domain is never blocked.

const COMMON = ['gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'live.co.uk', 'yahoo.com', 'yahoo.co.uk', 'proton.me']
// Real domains one letter away from a common one.
const REAL = new Set([...COMMON, 'mail.com', 'gmx.com', 'email.com', 'ymail.com', 'outlook.co', 'yahoo.co', 'yahoo.ca', 'yahoo.co.in', 'live.co', 'live.ca', 'we.com', 'he.com'])

/** Letters added, dropped, changed or swapped with a neighbour. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}

/** The address they probably meant, or null. */
export function emailSuggestion(email: string): string | null {
  const e = email.trim().toLowerCase(), at = e.lastIndexOf('@')
  const domain = e.slice(at + 1)
  if (at < 1 || domain.length < 4 || REAL.has(domain) || /\.(ac\.[a-z]{2}|edu(\.[a-z]{2})?)$/.test(domain)) return null
  let best: string | null = null, least = 3
  for (const c of COMMON) {
    // Short names get one slip: two would turn real domains into these.
    const n = distance(domain, c)
    if (n <= (c.length >= 9 ? 2 : 1) && n < least) { least = n; best = c }
  }
  return best ? `${e.slice(0, at)}@${best}` : null
}
