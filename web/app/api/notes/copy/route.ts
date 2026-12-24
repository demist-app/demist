import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { captureServer } from '@/lib/serverCapture'
import { featureAllowed } from '@/lib/features'
import { COPY_SOURCE, copyId, copyOf, loadShared, SHARE_ID } from '@/lib/sharedNotes'

// "Save a copy to my Demist" on a shared notes page. The browser sends only
// the link's id; the notes are read here from the same row the page shows.
// Everything is written as the student, so row level security applies.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const shareId = typeof body?.shareId === 'string' ? body.shareId : ''
  if (!SHARE_ID.test(shareId)) return refuse('not_found', 404)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return refuse('signed_out', 401)
  const { data: profile, error: pErr } = await supabase.from('profiles').select('is_internal').eq('id', user.id).maybeSingle()
  if (pErr) return refuse('failed', 500)
  if (!featureAllowed('save_copy', profile?.is_internal === true)) return refuse('not_open', 403)

  const { data: allowed, error: rErr } = await supabase.rpc('check_rate_limit', { p_key: `notes-copy:${user.id}`, p_max: 30, p_window_minutes: 60 })
  if (rErr) return refuse('failed', 500)
  if (!allowed) return refuse('rate_limited', 429)

  const { notes, failed } = await loadShared(shareId)
  if (failed) return refuse('failed', 500)
  if (!notes || !notes.sections.length) return refuse('not_found', 404)
  // Their own link: open the real lecture rather than copying it.
  if (notes.user_id === user.id) return NextResponse.json({ id: notes.session_id, saved: false })

  const id = copyId(user.id, shareId)
  const { summary, edits } = copyOf(notes)
  // Dated the day it was saved. When the lecture itself was held is not known,
  // and no module, transcript or words are claimed.
  const now = new Date().toISOString()
  const { error } = await supabase.from('sessions').insert({
    id, user_id: user.id, name: notes.title.slice(0, 100), summary, source: COPY_SOURCE, started_at: now, ended_at: now,
  })
  if (error?.code === '23505') return NextResponse.json({ id, saved: false })
  if (error) { console.error('notes copy:', error.code, error.message); return refuse('failed', 500) }
  if (edits) {
    const { error: eErr } = await supabase.from('note_edits').insert({ session_id: id, user_id: user.id, doc: edits })
    if (eErr) {
      // Half a copy is worse than none: take it back so pressing again starts clean.
      console.error('notes copy edits:', eErr.code, eErr.message)
      const { error: dErr } = await supabase.from('sessions').delete().eq('id', id)
      if (dErr) console.error('notes copy undo:', dErr.code, dErr.message)
      return refuse('failed', 500)
    }
  }
  await captureServer(user.id, 'shared_notes_copied', { sections: notes.sections.length, reminders: notes.reminders.length })
  return NextResponse.json({ id, saved: true })
}
