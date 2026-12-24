'use client'

import {
  loadedFrom,
  nextBlockFrom,
  withBlock,
  type LedgerBlock,
} from '@/features/ledger/core/history'
import { addMonths, type Month } from '@/features/ledger/core/month'
import type { LedgerData } from '@/features/ledger/core/view'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

/** Older blocks in a row that may not fit before the screen says it failed. */
const MAX_MISFITS = 3

const OLDER_BLOCK_PATH = '/api/ledger/older'

/** Our own route's answer, checked for shape only (a login page would not have it). */
function isBlock(value: unknown): value is LedgerBlock {
  return (
    typeof value === 'object' &&
    value !== null &&
    'before' in value &&
    'entries' in value &&
    'history' in value
  )
}

async function fetchBlock(from: Month, before: Month, signal: AbortSignal): Promise<LedgerBlock> {
  const query = new URLSearchParams({ from, before }).toString()
  const response = await fetch(`${OLDER_BLOCK_PATH}?${query}`, { signal })
  if (!response.ok) throw new Error(`older ledger block: ${response.status}`)
  const block: unknown = await response.json()
  if (!isBlock(block)) throw new Error('older ledger block: unexpected answer')
  return block
}

type State = {
  /** What the server last sent. */
  base: LedgerData
  /** `base` plus the older blocks read since. */
  growing: LedgerData
  /** On screen: `growing`, or what was there before while `growing` catches up. */
  shown: LedgerData
  /** The goal an older block could not be read for; walking further back tries again. */
  failedFor: Month | null
}

const startOf = (data: LedgerData) => data.history?.since ?? ''

/** Shows `growing` as soon as it reaches as far back as what is on screen. */
function grown(state: State, growing: LedgerData): State {
  const caughtUp = loadedFrom(growing, startOf(state.shown))
  return { ...state, growing, shown: caughtUp ? growing : state.shown, failedFor: null }
}

export type LedgerHistoryState = {
  /** The ledger loaded so far. */
  data: LedgerData
  /** The last older block could not be read. */
  failed: boolean
  retry: () => void
}

/**
 * Keeps `initial` loaded back to `target`, one block after another and behind
 * the user's clicks. When the server sends the ledger again (a save, a sync),
 * the older months are read again too, since any of them may have changed: what
 * was on screen stays until the new ledger reaches as far back, so nothing
 * empties and refills. Mount one per space (`key`).
 */
export function useLedgerHistory(initial: LedgerData, target: Month): LedgerHistoryState {
  const router = useRouter()
  const [state, setState] = useState<State>({
    base: initial,
    growing: initial,
    shown: initial,
    failedFor: null,
  })
  const misfits = useRef(0)
  const current = state.base === initial ? state : grown({ ...state, base: initial }, initial)
  if (current !== state) setState(current)

  const { growing, shown } = current
  const goal = [target, startOf(shown)].sort()[0] ?? target
  const failed = current.failedFor === goal
  const from = nextBlockFrom(growing, goal)

  useEffect(() => {
    const before = growing.history?.since
    if (from === null || before === undefined || failed) return
    const controller = new AbortController()
    fetchBlock(from, before, controller.signal).then(
      (block) => {
        if (controller.signal.aborted) return
        const next = withBlock(growing, block)
        if (next !== null) {
          misfits.current = 0
          setState((s) => (s.growing === growing ? grown(s, next) : s))
          return
        }
        // The ledger changed between the two reads: start again from a new one
        // (but never in a loop).
        misfits.current += 1
        if (misfits.current < MAX_MISFITS) router.refresh()
        else setState((s) => ({ ...s, failedFor: goal }))
      },
      () => {
        if (!controller.signal.aborted) setState((s) => ({ ...s, failedFor: goal }))
      },
    )
    return () => controller.abort()
  }, [from, growing, goal, failed, router])

  const retry = useCallback(() => {
    misfits.current = 0
    setState((s) => ({ ...s, failedFor: null }))
  }, [])
  return { data: shown, failed, retry }
}

/** Months kept loaded behind the oldest one a month table has shown. */
const MONTHS_BEHIND = 3

/**
 * {@link useLedgerHistory} for the screens with month tables (dashboard,
 * budget): `showMonth` tells the oldest month on screen, and a few before it
 * are read ahead so the arrows never wait.
 */
export function useMonthsHistory(
  initial: LedgerData,
  month: Month,
): LedgerHistoryState & { showMonth: (first: Month) => void } {
  const [oldest, setOldest] = useState(month)
  const history = useLedgerHistory(initial, addMonths(oldest, -MONTHS_BEHIND))
  const showMonth = useCallback(
    (first: Month) => setOldest((current) => (first < current ? first : current)),
    [],
  )
  return { ...history, showMonth }
}
