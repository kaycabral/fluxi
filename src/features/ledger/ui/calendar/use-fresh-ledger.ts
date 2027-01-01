'use client'

import type { LedgerData } from '@/features/ledger/core/view'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef } from 'react'

/** How old the ledger may get before the calendar asks for it again. */
export const LEDGER_FRESH_MS = 5 * 60 * 1000

/**
 * Moving around never reaches the server, so a calendar left open would miss
 * what the bank sync or another device wrote (and midnight). Coming back to
 * the tab, or calling the returned function, reloads an old ledger in the
 * background: the current one stays on screen until the new one arrives.
 */
export function useFreshLedger(data: LedgerData): () => void {
  const router = useRouter()
  const loadedAt = useRef<number | null>(null)
  useEffect(() => {
    loadedAt.current = Date.now()
  }, [data])

  const refreshIfOld = useCallback(() => {
    if (loadedAt.current === null || Date.now() - loadedAt.current < LEDGER_FRESH_MS) return
    // One request per ledger, however many moves happen meanwhile.
    loadedAt.current = Date.now()
    router.refresh()
  }, [router])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshIfOld()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refreshIfOld])

  return refreshIfOld
}
