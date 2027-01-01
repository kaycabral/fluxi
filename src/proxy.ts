import { logger } from '@cbrl/log'
import { safeNext } from '@cbrl/next'
import { refreshSession } from '@cbrl/supabase/proxy'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-pathname', request.nextUrl.pathname + request.nextUrl.search)
  let refreshFailed = false
  const { response, claims } = await refreshSession(request, {
    requestHeaders,
    onError: (error) => {
      refreshFailed = true
      logger.warn('session refresh failed', { err: error })
    },
  })
  if (request.method !== 'GET') return response

  // "Signed in" means verified claims, never just an auth cookie: a stale one
  // (other project, expired session, failed sign-in) would lock the user out of
  // the login and bounce between it and the painel.
  if (claims === null) {
    if (request.nextUrl.pathname === '/login' && !refreshFailed) clearAuthCookies(request, response)
    return response
  }
  const destination = signedInDestination(request)
  if (destination === null) return response
  const redirect = NextResponse.redirect(new URL(destination, request.url))
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie)
  return redirect
}

function signedInDestination(request: NextRequest): string | null {
  const { pathname, searchParams } = request.nextUrl
  if (pathname === '/login') return safeNext(searchParams.get('next'), '/painel')
  if (pathname === '/' && !searchParams.has('home')) return '/painel'
  return null
}

// Session cookies, chunked or not; the PKCE code verifier is left alone.
const AUTH_COOKIE = /^sb-.+-auth-token(\.\d+)?$/

/**
 * On the login, a cookie that did not verify is dead weight: drop it so the
 * next sign-in starts clean. Skipped on a refresh failure, where it may still
 * be a good session.
 */
function clearAuthCookies(request: NextRequest, response: NextResponse): void {
  for (const { name } of request.cookies.getAll()) {
    if (AUTH_COOKIE.test(name)) response.cookies.delete(name)
  }
}

export const config = {
  // Every page and route handler (session refresh), skipping static assets, the
  // CSP report endpoint (browsers post reports without credentials) and the
  // served version (polled by every open page, needs no session).
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/csp-report|api/version|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|webmanifest)$).*)',
  ],
}
