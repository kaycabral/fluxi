import { logger } from '@cbrl/log'
import { safeNext } from '@cbrl/next'
import { updateSession } from '@cbrl/supabase/proxy'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-pathname', request.nextUrl.pathname + request.nextUrl.search)
  const response = await updateSession(request, {
    requestHeaders,
    onError: (error) => logger.warn('session refresh failed', { err: error }),
  })
  const destination = signedInDestination(request)
  if (destination === null) return response
  const redirect = NextResponse.redirect(new URL(destination, request.url))
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie)
  return redirect
}

function signedInDestination(request: NextRequest): string | null {
  if (request.method !== 'GET' || !hasSession(request)) return null
  const { pathname, searchParams } = request.nextUrl
  if (pathname === '/login') return safeNext(searchParams.get('next'), '/painel')
  if (pathname === '/' && !searchParams.has('home')) return '/painel'
  return null
}

function hasSession(request: NextRequest): boolean {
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
