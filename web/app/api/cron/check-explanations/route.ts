// Daily: asks for one real explanation, the way the website does, and emails us
// if none comes back. Live explanations were down for 25 days in August and
// September 2026 (used-up credit) and nobody noticed. This also catches a model
// being switched off or a bad key. Signs in as the store demo account, which is
// internal, so it stays out of the figures. Costs about 0.01 US cents a run.
//
// Auth: Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; with no
// CRON_SECRET set the route refuses every request. ?dry=1 never emails.
import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { sendEmail } from '@/lib/email'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Null when an explanation came back, otherwise what went wrong. */
async function problem(): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const { data: link, error } = await createAdminClient().auth.admin.generateLink({ type: 'magiclink', email: 'store-demo@demist.app' })
  if (error || !link.properties) return `could not sign in to test: ${error?.message}`
  const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: auth, error: otpError } = await anon.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' })
  if (otpError || !auth.session) return `could not sign in to test: ${otpError?.message}`
  try {
    const res = await fetch(`${url}/functions/v1/detect-terms`, {
      method: 'POST',
      signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${auth.session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ candidates: [{ term: 'ATP synthase', sentence: 'The proton motive force drives ATP synthase across the inner membrane.' }], subject: 'Biology', year: 2, known_terms: [], lecture_language: 'en' }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return `detect-terms answered ${res.status} ${body.error ?? ''}`.trim()
    return body.terms?.[0]?.definition ? null : 'detect-terms answered without an explanation'
  } finally {
    await anon.auth.signOut({ scope: 'local' })
  }
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const dry = new URL(req.url).searchParams.get('dry') === '1'
  const check = () => problem().catch(e => String(e))
  let wrong = await check()
  // One slow answer is not an outage.
  if (wrong) { await new Promise(r => setTimeout(r, 5_000)); wrong = await check() }
  if (!wrong) return NextResponse.json({ ok: true })
  console.error('check-explanations:', wrong)
  if (dry) return NextResponse.json({ ok: false, wrong, sent: false }, { status: 500 })
  const lines = ['The daily check asked for an explanation and did not get one, twice. Students in the browser and iPhone app probably see none either.', `What came back: ${wrong}`, 'Look at the detect-terms logs in Supabase, then the balance and model list at platform.openai.com.']
  const mail = await sendEmail({ to: 'hello@demist.app', subject: 'Live explanations are not working in Demist', tag: 'outage', text: lines.join('\n\n'), html: lines.map(l => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('') })
  if (!mail.ok) console.error('check-explanations: email', mail.error)
  return NextResponse.json({ ok: false, wrong, sent: mail.ok }, { status: 500 })
}
