// Daily: one email listing reports nobody has finished yet, so a missed email
// never means a missed report. The terms promise an answer within 2 working
// days. Sends nothing when none are open. Scheduled in vercel.json.
//
// Auth: Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; with no
// CRON_SECRET set the route refuses every request.
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { remindOpenReports } from '@/lib/reports'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const dry = new URL(req.url).searchParams.get('dry') === '1'
  const r = await remindOpenReports(createAdminClient(), dry)
  return NextResponse.json(r, { status: r.error ? 500 : 200 })
}
