'use client'

import { DEV_USER } from '@/lib/dev-user'
import { safeNext } from '@cbrl/next'
import { isSupabaseConfigured } from '@cbrl/supabase'
import { useGoogleSignIn as useSupabaseGoogleSignIn } from '@cbrl/supabase/react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useCallback } from 'react'
import { toast } from 'sonner'

const AUTH_PARAMS = ['login', 'login_error', 'next']

/** Current path + query without the auth flags, so sign-in returns to the same page. */
function currentPath(pathname: string, searchParams: URLSearchParams): string {
  const params = new URLSearchParams(searchParams.toString())
  for (const key of AUTH_PARAMS) params.delete(key)
  const qs = params.toString()
  return qs ? `${pathname}?${qs}` : pathname
}

function notifySignInFailure(): void {
  toast.error('Não foi possível entrar com o Google. Tenta de novo.')
}

/**
 * Dev only: signs in as the seeded `DEV_USER` through `/api/e2e-signin` (needs
 * `ENABLE_TEST_AUTH=true`) and opens the app. False when that route is off
 * (404), so the caller falls back to the real Google redirect.
 */
async function devSignIn(next: string): Promise<boolean> {
  const res = await fetch('/api/e2e-signin', {
    method: 'POST',
    body: JSON.stringify({ email: DEV_USER.email, password: DEV_USER.password }),
  })
  if (!res.ok) return false
  window.location.assign(next === '/' ? '/painel' : next)
  return true
}

/**
 * Google sign-in (`@cbrl/supabase/react`) landing on the `next` param
 * (same-origin) or the page the user was on, with the app's toasts.
 */
export function useGoogleSignIn() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const next = safeNext(searchParams.get('next'), null) ?? currentPath(pathname, searchParams)
  const { signIn: startSignIn, pending } = useSupabaseGoogleSignIn({
    next,
    onError: notifySignInFailure,
  })

  const signIn = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      toast.error('Login indisponível no momento. Tenta de novo mais tarde.')
      return
    }
    // Statically false in production builds, so the dev branch is stripped.
    if (process.env.NODE_ENV === 'development' && (await devSignIn(next))) return
    await startSignIn()
  }, [startSignIn, next])

  return { signIn, loading: pending }
}
