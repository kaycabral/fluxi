'use client'

import { getSupabaseBrowserClient } from '@cbrl/supabase/client'
import { useRouter } from 'next/navigation'
import { useCallback } from 'react'

/** Signs out of this device only (other sessions stay) and goes home. */
export function useSignOut() {
  const router = useRouter()
  return useCallback(async () => {
    await getSupabaseBrowserClient()?.auth.signOut({ scope: 'local' })
    router.push('/')
    router.refresh()
  }, [router])
}
