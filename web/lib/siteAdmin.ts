import { createClient } from '@/lib/supabase-server'
import { createAdminClient } from '@/lib/supabaseAdmin'

/** The service-role client, only if whoever is signed in is in site_admins
 *  (migration 055). Null for everyone else. */
export async function adminOnly() {
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) return null
  const admin = createAdminClient()
  const { data, error } = await admin.from('site_admins').select('user_id').eq('user_id', user.id).maybeSingle()
  if (error) throw new Error(`site_admins: ${error.code} ${error.message}`)
  return data ? admin : null
}
