import 'server-only'

import { monthRange } from '@/features/ledger/core/month'
import {
  anchoredAccounts,
  firstLandingMonth,
  projectMonths,
  type MonthResult,
} from '@/features/ledger/core/projection'
import { loadForecastMarks } from './ledger-window.repo'
import { EPOCH, loadLedger, type LedgerSnapshot, type MonthWindow } from './ledger.repo'
import { type Scope } from './scope-filter'

export type LedgerProjection = {
  ledger: LedgerSnapshot
  /** Only the months of the requested window. */
  months: MonthResult[]
}

/**
 * Project `scope`'s ledger over `window`. Balances accumulate from each
 * account's opening balance over every entry, so the whole ledger up to
 * `window.to` is loaded, the projection runs from the first month an entry
 * lands in and the earlier months are dropped from the result.
 */
export async function projectLedger(
  scope: Scope,
  window: MonthWindow,
  /** `YYYY-MM-DD`: anchors the bank-fed accounts (`anchoredAccounts`); null = not anchored. */
  today: string | null = null,
): Promise<LedgerProjection> {
  const [ledger, forecasts] = await Promise.all([
    loadLedger(scope, { from: EPOCH, to: window.to }),
    today === null ? undefined : loadForecastMarks(scope, today),
  ])
  const feed =
    today === null
      ? undefined
      : { connectedAccountIds: ledger.connectedAccountIds, today, forecasts }
  const first = firstLandingMonth(ledger.entries)
  const start = first !== null && first < window.from ? first : window.from
  const months = projectMonths({
    entries: ledger.entries,
    overrides: ledger.overrides,
    categories: ledger.categories,
    accounts:
      feed === undefined ? ledger.accounts : anchoredAccounts(ledger.accounts, ledger, feed),
    feed,
    months: monthRange(start, window.to),
  }).filter((m) => m.month >= window.from)
  return { ledger, months }
}
