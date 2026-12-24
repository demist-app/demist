import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabaseAdmin'
import { captureServer } from '@/lib/serverCapture'
import { groundedNotes, parseNotes, reminders } from '@/lib/lectureNotes'
import { editedSections } from '@/lib/noteEditsServer'
import { sharingRefusal } from '@/lib/sharingRules'

// Shares one lecture's notes as demist.app/n/<id> (migration 047).
//
// The copy is made HERE, from the owner's own saved notes and transcript, in
// the same grounded form the notes panel shows (lib/lectureNotes.ts), so a
// share link can only ever carry real Demist notes, never text a client
// sent. When the student has changed their notes, their saved version is what
// is copied: it is what they were looking at when they pressed Share.
// The transcript itself is never copied. Sharing again refreshes the
// copy and keeps the link; DELETE stops sharing.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function sessionIdFrom(req: NextRequest): Promise<string | null> {
  const body = await req.json().catch(() => null)
  const id = typeof body?.sessionId === 'string' ? body.sessionId : ''
  return UUID.test(id) ? id : null
}

export async function POST(req: NextRequest) {
  const sessionId = await sessionIdFrom(req)
  if (!sessionId) return NextResponse.json({ error: 'bad_session' }, { status: 400 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 })

  const admin = createAdminClient()
  let no: string | null
  try { no = await sharingRefusal(admin, user.id) } catch (e) { console.error((e as Error).message); return NextResponse.json({ error: 'lookup_failed' }, { status: 500 }) }
  if (no) return NextResponse.json({ error: no }, { status: 403 })

  const { data: s, error: sErr } = await admin
    .from('sessions').select('id, user_id, name, subject, summary, transcript')
    .eq('id', sessionId).eq('user_id', user.id).maybeSingle()
  if (sErr) return NextResponse.json({ error: 'lookup_failed' }, { status: 500 })
  if (!s) return NextResponse.json({ error: 'not_found' }, { status: 404 })

  const notes = parseNotes(s.summary as string | null)
  const transcript = (s.transcript as string | null) ?? null
  const edit = notes ? await editedSections(supabase, sessionId, user.id) : null
  if (edit?.failed) return NextResponse.json({ error: 'lookup_failed' }, { status: 500 })
  const sections = edit?.sections ?? (notes ? groundedNotes(notes, transcript) : [])
  const remind = reminders(transcript)
  if (!sections.length) return NextResponse.json({ error: 'no_notes' }, { status: 409 })

  const title = String(s.name || s.subject || 'Lecture notes').trim().slice(0, 200) || 'Lecture notes'

  // The owner's invite code, so a classmate who signs up from the notes is
  // their referral (migration 045). Made on first ask, as the invite page does.
  const { data: code } = await supabase.rpc('my_referral_code')
  const refCode = typeof code === 'string' ? code : null

  const { data: existing, error: eErr } = await admin.from('shared_notes').select('id, hidden_at').eq('session_id', sessionId).maybeSingle()
  if (eErr) return NextResponse.json({ error: 'lookup_failed' }, { status: 500 })
  // Taken down after a report: sharing again must not put it back.
  if (existing?.hidden_at) return NextResponse.json({ error: 'removed' }, { status: 403 })
  const id = (existing?.id as string | undefined) ?? randomBytes(18).toString('base64url')

  const { error: wErr } = await admin.from('shared_notes').upsert(
    { id, user_id: user.id, session_id: sessionId, title, sections, reminders: remind, ref_code: refCode, created_at: new Date().toISOString() },
    { onConflict: 'session_id' },
  )
  // Supabase writes resolve with an error rather than throwing.
  if (wErr) return NextResponse.json({ error: 'save_failed' }, { status: 500 })

  await captureServer(user.id, 'notes_shared', { first_time: !existing, sections: sections.length, reminders: remind.length })
  return NextResponse.json({ id, url: `https://www.demist.app/n/${id}` })
}

export async function DELETE(req: NextRequest) {
  const sessionId = await sessionIdFrom(req)
  if (!sessionId) return NextResponse.json({ error: 'bad_session' }, { status: 400 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'signed_out' }, { status: 401 })

  const { error } = await createAdminClient().from('shared_notes').delete().eq('session_id', sessionId).eq('user_id', user.id).is('hidden_at', null)
  if (error) return NextResponse.json({ error: 'delete_failed' }, { status: 500 })
  await captureServer(user.id, 'notes_share_stopped', {})
  return NextResponse.json({ ok: true })
}
