'use client'

import type { FoundLedger } from '@/features/ledger/core/view'
import { useCallback, useEffect, useState } from 'react'

const SEARCH_PATH = '/api/ledger/search'

/** Our own route's answer, checked for shape only (a login page would not have it). */
function isFound(value: unknown): value is FoundLedger {
  return (
    typeof value === 'object' &&
    value !== null &&
    'entries' in value &&
    'connectedAccountIds' in value
  )
}

async function fetchFound(request: string, signal: AbortSignal): Promise<FoundLedger> {
  const response = await fetch(SEARCH_PATH, {
    method: 'POST',
    body: new URLSearchParams(request),
    signal,
  })
  if (!response.ok) throw new Error(`ledger search: ${response.status}`)
  const found: unknown = await response.json()
  if (!isFound(found)) throw new Error('ledger search: unexpected answer')
  return found
}

type LedgerSearchState = {
  /** What the whole ledger has for the request; null until it is known. */
  found: FoundLedger | null
  /** The last try did not get an answer. */
  failed: boolean
  retry: () => void
}

/**
 * Asks the database what the whole ledger has for `request`
 * (`searchRequestOf`; `''` = nothing asked), `delay` ms after it settles. Only
 * the last request counts. A new `version` (the ledger changed: a save, a
 * sync) asks again, keeping the last answer on screen meanwhile.
 */
export function useLedgerSearch(request: string, version: unknown, delay = 0): LedgerSearchState {
  const [answer, setAnswer] = useState<{ request: string; found: FoundLedger } | null>(null)
  const [failure, setFailure] = useState<{ request: string } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (request === '') return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetchFound(request, controller.signal).then(
        (found) => {
          if (controller.signal.aborted) return
          setAnswer({ request, found })
          setFailure(null)
        },
        () => {
          if (!controller.signal.aborted) setFailure({ request })
        },
      )
    }, delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [request, version, attempt, delay])

  const retry = useCallback(() => {
    setFailure(null)
    setAttempt((n) => n + 1)
  }, [])
  return {
    found: answer?.request === request ? answer.found : null,
    failed: failure?.request === request,
    retry,
  }
}
