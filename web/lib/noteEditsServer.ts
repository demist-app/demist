import type { createClient } from '@/lib/supabase-server'
import { featureAllowed, FEATURES, type FeatureState } from '@/lib/features'
import type { NotesSection } from '@/lib/lectureNotes'
import { readEdit } from '@/lib/noteEdits'

// The student's own version of a lecture's notes, for the routes that copy
// notes to other people: they must get what the student sees, not the
// original. Read as the student (owner-only by row level security; the service
// role has no grant on this table). null: no changes, use the original.
// A heading with nothing under it is left out, as those readers expect points.
export async function editedSections(supabase: Awaited<ReturnType<typeof createClient>>, sessionId: string, userId: string): Promise<{ sections: NotesSection[] | null; failed: boolean }> {
  if ((FEATURES.edit_notes as FeatureState) === 'off') return { sections: null, failed: false }
  const [p, e] = await Promise.all([
    supabase.from('profiles').select('is_internal').eq('id', userId).maybeSingle(),
    supabase.from('note_edits').select('doc').eq('session_id', sessionId).maybeSingle(),
  ])
  // Falling back to the original could share a line the student took out.
  if (p.error || e.error) return { sections: null, failed: true }
  if (!e.data || !featureAllowed('edit_notes', p.data?.is_internal === true)) return { sections: null, failed: false }
  return { sections: readEdit(e.data.doc)?.filter(s => s.points.length) ?? null, failed: false }
}
