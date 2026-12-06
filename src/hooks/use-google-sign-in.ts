'use client'

import { DEV_USER } from '@/lib/dev-user'
import { isSupabaseConfigured } from '@cbrl/supabase'
import { useGoogleSignIn as useSupabaseGoogleSignIn } from '@cbrl/supabase/react'
import { useCallback } from 'react'
import { toast } from 'sonner'

function notifySignInFailure(): void {
  toast.error('Não foi possível entrar com o Google. Tenta de novo.')
}

/**
 * Dev only: signs in as the seeded `DEV_USER` through `/api/e2e-signin` (needs
 * `ENABLE_TEST_AUTH=true`) and opens `next`. False when that route is off (404),
 * so the caller falls back to the real Google redirect.
 */
async function devSignIn(next: string): Promise<boolean> {
  const res = await fetch('/api/e2e-signin', {
    method: 'POST',
    body: JSON.stringify({ email: DEV_USER.email, password: DEV_USER.password }),
  })
  if (!res.ok) return false
  window.location.assign(next)
  return true
}

/** Google sign-in (`@cbrl/supabase/react`) landing on `next`, with the app's toasts. */
export function useGoogleSignIn(next: string) {
  const { signIn: startSignIn, pending } = useSupabaseGoogleSignIn({
    next,
    onError: notifySignInFailure,
  })

  const signIn = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      toast.error('Login indisponível no momento. Tenta de novo mais tarde.')
      return
    }
    if (process.env.NODE_ENV === 'development' && (await devSignIn(next))) return
    await startSignIn()
  }, [startSignIn, next])

  return { signIn, pending }
}
