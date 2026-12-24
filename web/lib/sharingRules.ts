import { meetsMinimumAge } from '@/lib/age'
import type { createAdminClient } from '@/lib/supabaseAdmin'

// Who may share notes or use study groups, decided on the server. The date of
// birth question elsewhere can be put off; for anything other people see, it
// cannot. Null means they may.
export type SharingRefusal = 'age_unknown' | 'too_young' | 'blocked'

export async function sharingRefusal(admin: ReturnType<typeof createAdminClient>, userId: string): Promise<SharingRefusal | null> {
  const [p, b] = await Promise.all([
    admin.from('profiles').select('date_of_birth').eq('id', userId).maybeSingle(),
    admin.from('sharing_blocks').select('user_id').eq('user_id', userId).maybeSingle(),
  ])
  if (p.error || b.error) throw new Error(`sharing rules: ${p.error?.message ?? b.error?.message}`)
  if (b.data) return 'blocked'
  const old = meetsMinimumAge(p.data?.date_of_birth as string | null | undefined)
  return old === null ? 'age_unknown' : old ? null : 'too_young'
}
