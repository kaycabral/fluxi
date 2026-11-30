'use client'

import { getSupabaseBrowserClient } from '@cbrl/supabase/client'
import { useRouter } from 'next/navigation'
import { useCallback } from 'react'

/**
 * Signs out and goes home. `scope: 'global'` ends every session of the
 * account (all devices); the default ends only this one.
 */
export function useSignOut() {
  const router = useRouter()
  return useCallback(
    async (options?: { scope?: 'local' | 'global' }) => {
      await getSupabaseBrowserClient()?.auth.signOut({ scope: options?.scope ?? 'local' })
      router.push('/')
      router.refresh()
    },
    [router],
  )
}
