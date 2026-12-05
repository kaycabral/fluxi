import { logger } from '@cbrl/log'
import { updateSession } from '@cbrl/supabase/proxy'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-pathname', request.nextUrl.pathname + request.nextUrl.search)
  const response = await updateSession(request, {
    requestHeaders,
    onError: (error) => logger.warn('session refresh failed', { err: error }),
  })
  if (!isSignedInLandingVisit(request)) return response
  const painel = NextResponse.redirect(new URL('/painel', request.url))
  for (const cookie of response.cookies.getAll()) painel.cookies.set(cookie)
  return painel
}

function isSignedInLandingVisit(request: NextRequest): boolean {
  if (request.method !== 'GET' || request.nextUrl.pathname !== '/') return false
  if (request.nextUrl.searchParams.has('home')) return false
  return request.cookies
    .getAll()
    .some(
      ({ name, value }) => name.startsWith('sb-') && name.includes('-auth-token') && value !== '',
    )
}

export const config = {
  // Every page and route handler (session refresh), skipping static assets and
  // the CSP report endpoint (browsers post reports without credentials).
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/csp-report|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|webmanifest)$).*)',
  ],
}
