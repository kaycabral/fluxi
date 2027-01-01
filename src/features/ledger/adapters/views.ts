import 'server-only'

import { healthByBank, type Clock, type ConnectionHealth } from '@/features/bank-feed/core/health'
import type { LedgerBlock } from '@/features/ledger/core/history'
import type { Month } from '@/features/ledger/core/month'
import { payablesWindow, settledPayments } from '@/features/ledger/core/payments'
import type { SearchQuery } from '@/features/ledger/core/search'
import type { BudgetVersion } from '@/features/ledger/core/types'
import type { FoundLedger, LedgerData, LedgerRefs, LedgerRows } from '@/features/ledger/core/view'
import { readBackend, type BackendRead } from '@cbrl/next/server'
import { listSpaceConnections, listUnlinkedConnectedInstitutions } from './connections.repo'
import {
  loadForecastMarks,
  loadLedgerBlock,
  loadLedgerWindow,
  loadOpenBills,
  searchLedger,
  similarText,
} from './ledger-window.repo'
import {
  EPOCH,
  listAccounts,
  listBanks,
  listBudgetGroups,
  listBudgetVersions,
  listCategories,
  listConnectedAccountIds,
  listSeries,
  listTags,
  loadLedger,
  usualAccountId,
  type MonthWindow,
} from './ledger.repo'
import { projectLedger } from './projection'
import { type Scope } from './scope-filter'

/**
 * Page loaders: what each signed-in page hands its client view, read through
 * `readBackend` so an unavailable database degrades the page ("Tentar de
 * novo") instead of crashing it. All reads are scoped by `scope`.
 */

export function loadRefs(scope: Scope, today: string): Promise<BackendRead<LedgerRefs>> {
  return readBackend(
    async () => {
      const [banks, accounts, categories, budgetGroups, tags, connectedAccountIds, series, usual] =
        await Promise.all([
          listBanks(scope),
          listAccounts(scope),
          listCategories(scope),
          listBudgetGroups(scope),
          listTags(scope),
          listConnectedAccountIds(scope),
          listSeries(scope),
          usualAccountId(scope, today),
        ])
      return {
        banks,
        accounts,
        categories,
        budgetGroups,
        tags,
        today,
        connectedAccountIds,
        series,
        usualAccountId: usual,
      }
    },
    { label: 'ledger refs' },
  )
}

/**
 * The ledger up to `window.to`, every entry since the first: balances
 * accumulate from the accounts' opening balances, so the client projection
 * needs the whole history before the window too. `today` (`YYYY-MM-DD`)
 * anchors the bank-fed accounts (`FeedRule`).
 */
export function loadLedgerData(
  scope: Scope,
  window: MonthWindow,
  today: string,
): Promise<BackendRead<LedgerData>> {
  return readBackend(
    async () => {
      const [{ connectedAccountIds, ...ledger }, forecasts] = await Promise.all([
        loadLedger(scope, { from: EPOCH, to: window.to }),
        loadForecastMarks(scope, today),
      ])
      return {
        ...ledger,
        payments: settledPayments(ledger, connectedAccountIds, today),
        feed: { connectedAccountIds, today, forecasts },
      }
    },
    { label: 'ledger' },
  )
}

/**
 * The ledger a screen opens with: everything from `since` on and the balance
 * the older transactions add up to (`LedgerData.history`); the client asks for
 * older blocks as it needs them (`loadOlderBlock`). Never starts after the
 * current month: what is folded is always the past.
 */
export function loadLedgerSince(
  scope: Scope,
  since: Month,
  today: string,
): Promise<BackendRead<LedgerData>> {
  const month = today.slice(0, 7)
  return readBackend(
    async () => {
      const [banks, accounts, categories, budgetGroups, window, forecasts] = await Promise.all([
        listBanks(scope),
        listAccounts(scope),
        listCategories(scope),
        listBudgetGroups(scope),
        loadLedgerWindow(scope, since < month ? since : month),
        loadForecastMarks(scope, today),
      ])
      const { connectedAccountIds, ...ledger } = window
      return {
        banks,
        accounts,
        categories,
        budgetGroups,
        ...ledger,
        payments: settledPayments(ledger, connectedAccountIds, today),
        feed: { connectedAccountIds, today, forecasts },
      }
    },
    { label: 'ledger window' },
  )
}

/** The plain transactions of `[from, before)` and the balances before them. */
export function loadOlderBlock(
  scope: Scope,
  from: Month,
  before: Month,
): Promise<BackendRead<LedgerBlock>> {
  return readBackend(() => loadLedgerBlock(scope, from, before), { label: 'ledger block' })
}

/** What `query` finds or, when that is nothing, what its nearest words do. */
async function searchForgiving(scope: Scope, query: SearchQuery): Promise<FoundLedger> {
  const found = await searchLedger(scope, query)
  if (found.entries.length > 0 || query.text.trim() === '') return found
  const text = await similarText(scope, query.text)
  return text === null ? found : { ...(await searchLedger(scope, { ...query, text })), text }
}

/** What `query` can match in the whole ledger, whatever the screen has loaded. */
export function loadSearch(
  scope: Scope,
  query: SearchQuery,
  today: string,
): Promise<BackendRead<FoundLedger>> {
  return readBackend(
    async () => {
      const [found, forecasts] = await Promise.all([
        searchForgiving(scope, query),
        loadForecastMarks(scope, today),
      ])
      return { ...found, forecasts }
    },
    { label: 'ledger search' },
  )
}

/**
 * What "Contas" on the dashboard needs, asked on its own: which bills are
 * overdue never depends on the months the screen loaded.
 */
export function loadBills(scope: Scope, today: string): Promise<BackendRead<LedgerRows>> {
  const { from, to } = payablesWindow(today.slice(0, 7))
  return readBackend(() => loadOpenBills(scope, from, to), { label: 'open bills' })
}

/** Institutions connected in the space with no linked account ("Saldo hoje" shows them at R$ 0,00). */
export function loadConnectedBanks(scope: Scope): Promise<BackendRead<string[]>> {
  return readBackend(() => listUnlinkedConnectedInstitutions(scope), { label: 'connected banks' })
}

/** Health of the space's connections per "Saldo hoje" bank (`healthByBank`), told in `clock`. */
export function loadBankHealth(
  scope: Scope,
  clock: Clock,
): Promise<BackendRead<Record<string, ConnectionHealth>>> {
  return readBackend(async () => healthByBank(await listSpaceConnections(scope), clock), {
    label: 'connection health',
  })
}

/** Budget versions of the user, oldest first. */
export function loadBudgetVersions(scope: Scope): Promise<BackendRead<BudgetVersion[]>> {
  return readBackend(() => listBudgetVersions(scope), { label: 'budget versions' })
}

export type AccountsData = {
  firstMonth: Month
  laterMonth: Month
  /** Balance per account at the end of each month (null when it was not projected). */
  firstClosing: Record<string, number> | null
  laterClosing: Record<string, number> | null
}

/** Balances at the end of `first` and of `later` for the accounts page. */
export function loadAccountBalances(
  scope: Scope,
  first: Month,
  later: Month,
  today: string,
): Promise<BackendRead<AccountsData>> {
  return readBackend(
    async () => {
      const { months } = await projectLedger(scope, { from: first, to: later }, today)
      return {
        firstMonth: first,
        laterMonth: later,
        firstClosing: months.at(0)?.closingBalances ?? null,
        laterClosing: months.at(-1)?.closingBalances ?? null,
      }
    },
    { label: 'account balances' },
  )
}
