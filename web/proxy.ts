import { NextRequest, NextResponse } from 'next/server'
import { LANGUAGE_COOKIE, landingFor } from '@/lib/siteLanguage'

// Optimistic server-side auth check: redirect unauthenticated requests before
// they reach app pages. The client-side guard in (app)/layout.tsx remains as
// a second layer for full JWT validation.
// NOTE: @supabase/ssr cannot be imported in proxy.ts; use cookie presence check only.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // The home page in the visitor's own language. The query string stays, so
  // campaign links are still counted.
  if (pathname === '/') {
    const locale = landingFor(request.headers.get('accept-language'), request.cookies.get(LANGUAGE_COOKIE)?.value)
    if (!locale) return NextResponse.next()
    const url = request.nextUrl.clone()
    url.pathname = `/${locale}`
    const res = NextResponse.redirect(url, 307)
    res.headers.set('Cache-Control', 'private, no-store')
    res.headers.set('Vary', 'Accept-Language, Cookie')
    return res
  }

  // Only guard app routes
  const isAppRoute =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/flashcards') ||
    pathname.startsWith('/glossary') ||
    pathname.startsWith('/history') ||
    pathname.startsWith('/import') ||
    pathname.startsWith('/profile') ||
    pathname.startsWith('/stats') ||
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/study') ||
    pathname.startsWith('/quiz') ||
    pathname.startsWith('/leaderboard') ||
    pathname.startsWith('/groups') ||
    pathname.startsWith('/admin')

  if (!isAppRoute) return NextResponse.next()

  // Check for Supabase session cookie (sb-<project-ref>-auth-token)
  // A session too big for one cookie is split into ...-auth-token.0, .1 and so
  // on, with no plain one. Missing those locked people out after a good sign-in.
  const hasSession = request.cookies.getAll().some(
    (c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name) && c.value.length > 0
  )

  if (!hasSession) {
    const loginUrl = new URL('/login', request.url)
    // With the query: an email's upgrade link is /dashboard?upgrade=..., and
    // dropping the query meant signing in landed on Home with no paywall.
    loginUrl.searchParams.set('next', pathname + request.nextUrl.search)
    return NextResponse.redirect(loginUrl)
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/',
    '/dashboard/:path*',
    '/flashcards/:path*',
    '/glossary/:path*',
    '/history/:path*',
    '/import/:path*',
    '/profile/:path*',
    '/stats/:path*',
    '/onboarding/:path*',
    '/study/:path*',
    '/quiz/:path*',
    '/leaderboard/:path*',
    '/space/:path*',
    '/groups/:path*',
    '/admin/:path*',
  ],
}
