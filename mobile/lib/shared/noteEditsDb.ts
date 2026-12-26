// GENERATED from web/lib/noteEditsDb.ts by scripts/sync-shared.mjs. Do not edit here.
// The note_edits table (migration 049) as lib/noteEdits.ts needs it. The
// client is passed in so scripts/test-note-edits-live.ts can run this against
// the real database.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { EditBackend, WriteResult } from './noteEdits'

type DbError = { code?: string | null; message?: string | null } | null

export function noteEditBackend(sb: SupabaseClient, sessionId: string, report: (op: string, error: NonNullable<DbError>) => void): EditBackend {
  const table = () => sb.from('note_edits')
  const outcome = (op: string, error: DbError): WriteResult | null => {
    if (!error) return null
    if (error.code === '23505') return 'clash'      // a version is already there
    report(op, error)
    return error.code === '23514' ? 'too_long' : 'failed'
  }
  return {
    async read() {
      const { data, error } = await table().select('doc, updated_at').eq('session_id', sessionId).maybeSingle()
      return { row: data, failed: !!error }
    },
    async insert(doc, stamp) {
      const { error } = await table().insert({ session_id: sessionId, doc, updated_at: stamp })
      return outcome('insert', error) ?? 'ok'
    },
    // Only if the row is still the one we last saw. No row back: it is not.
    async update(doc, stamp, base) {
      const { data, error } = await table().update({ doc, updated_at: stamp }).eq('session_id', sessionId).eq('updated_at', base).select('session_id')
      return outcome('update', error) ?? (data?.length ? 'ok' : 'clash')
    },
    async remove(base) {
      const { data, error } = await table().delete().eq('session_id', sessionId).eq('updated_at', base).select('session_id')
      return outcome('delete', error) ?? (data?.length ? 'ok' : 'clash')
    },
  }
}

