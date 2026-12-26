import { createServerClient } from '@supabase/ssr'
import { createClient as createTokenClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

export async function createClient() {
  const cookieStore = await cookies()
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // setAll called from a Server Component - cookies can only be
            // mutated in middleware or Server Actions, so this is a no-op.
          }
        },
      },
    }
  )
}

/**
 * The student behind a request, from the website (cookies) or the iPhone app
 * (its own access token in the Authorization header). Either way the token is
 * checked with Supabase, and the client returned reads as that student.
 */
export async function requestUser(req: Request) {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) {
    const supabase = await createClient()
    return { supabase, user: (await supabase.auth.getUser()).data.user }
  }
  const supabase = createTokenClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return { supabase, user: (await supabase.auth.getUser(token)).data.user }
}
