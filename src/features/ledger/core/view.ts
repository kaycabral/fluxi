import type { EditTarget } from './entry-form'
import type { ForecastMarks } from './forecast'
import { accountsBefore, type LedgerHistory } from './history'
import { addMonths, monthRange, type Month } from './month'
import type { Landing } from './occurrence'
import { paymentFor, settledPayments, type OccurrencePayment } from './payments'
import { firstLandingMonth, projectMonths, type FeedRule, type MonthResult } from './projection'
import type { SeriesRefs } from './series'
import type { Account, Bank, BudgetGroup, Category, Entry, EntryOverride } from './types'

/**
 * What the server hands the client views: the user's ledger from
 * `history.since` on (all of it without a `history`).
 * The views run the pure projection in the browser (it is cheap), so month
 * selection, filters and expansion need no round trip.
 */
export type LedgerData = {
  banks: Bank[]
  accounts: Account[]
  categories: Category[]
  /** Every budget group, archived ones included (old entries still point at them). */
  budgetGroups: BudgetGroup[]
  entries: Entry[]
  overrides: EntryOverride[]
  payments: OccurrencePayment[]
  /** Bank-fed accounts and today: their balance today is the bank's (`anchoredAccounts`). */
  feed: FeedRule
  /** What came before the loaded months; omitted = the whole ledger is here. */
  history?: LedgerHistory
}

/** The ledger's own rows, without the reference data around them. */
export type LedgerRows = Pick<LedgerData, 'entries' | 'overrides' | 'payments'>

/** What a search found in the whole ledger (`/api/ledger/search`). */
export type FoundLedger = LedgerRows & {
  connectedAccountIds: string[]
  /** Absent in an answer from before a deploy. */
  forecasts?: ForecastMarks
  /** What was searched instead: nothing says the text as typed (a typo). */
  text?: string
}

/** The found entries as a ledger of their own: no older months, so balances mean nothing in it. */
export function ledgerOf(
  found: FoundLedger,
  refs: Pick<LedgerData, 'banks' | 'accounts' | 'categories' | 'budgetGroups'>,
  today: string,
): LedgerData {
  const { banks, accounts, categories, budgetGroups } = refs
  const { connectedAccountIds, forecasts, entries, overrides } = found
  return {
    banks,
    accounts,
    categories,
    budgetGroups,
    entries,
    overrides,
    payments: settledPayments(found, connectedAccountIds, today),
    feed: { connectedAccountIds, today, forecasts },
  }
}

/** Reference data the entry sheet needs on every page. */
export type LedgerRefs = {
  banks: Bank[]
  accounts: Account[]
  categories: Category[]
  /** Every budget group, archived ones included; pickers show the active ones. */
  budgetGroups: BudgetGroup[]
  /** Every tag in use, sorted, for the tags autocomplete. */
  tags: string[]
  /** `YYYY-MM-DD` in São Paulo. */
  today: string
  /** Accounts a bank feed is mapped to: there the bank says what happened. */
  connectedAccountIds: string[]
  /** The account used the most lately, where a new entry starts; null = none yet. */
  usualAccountId?: string | null
  /** What repeats: a transaction of the bank only says which one it is of. */
  series: SeriesRefs
}

/**
 * Project `[from, to]`. Balances accumulate from each account's opening
 * balance over every entry, so the projection starts at the first month an
 * entry lands in when that is earlier and drops the months before `from`.
 * Months before `history.since` are incomplete (see `loadedFrom`).
 */
export function projectWindow(data: LedgerData, from: Month, to: Month): MonthResult[] {
  return projectSpan(data, from, to).filter((m) => m.month >= from)
}

/**
 * {@link projectWindow} without dropping the months before `from`: every month
 * from the first landing (or `from`, if earlier) to `to`.
 */
export function projectSpan(data: LedgerData, from: Month, to: Month): MonthResult[] {
  const first = firstLandingMonth(data.entries)
  const start = first !== null && first < from ? first : from
  return projectMonths({
    entries: data.entries,
    overrides: data.overrides,
    accounts: accountsBefore(data),
    months: monthRange(start, to),
    categories: data.categories,
    feed: data.feed,
  })
}

/**
 * The ledger as if only the accounts `ids` existed (null = every account):
 * the others leave every total, balance and list exactly as archived ones do
 * (`archivedFilter`), so a transfer to one of them moves only the side kept.
 */
export function narrowToAccounts(data: LedgerData, ids: readonly string[] | null): LedgerData {
  if (ids === null) return data
  const kept = new Set(ids)
  return {
    ...data,
    accounts: data.accounts.map((a) => (kept.has(a.id) ? a : { ...a, archived: true })),
  }
}

/** {@link projectSpan} for one ledger, projecting each month only once. */
export type Timeline = { span: (from: Month, to: Month) => MonthResult[] }

/**
 * The projection of `data`, extended as later months are asked for: walking
 * the calendar costs only the months not seen yet, not the whole history again.
 */
export function createTimeline(data: LedgerData): Timeline {
  const first = firstLandingMonth(data.entries)
  const accounts = accountsBefore(data)
  const projected: MonthResult[] = []

  const project = (months: Month[], opening: readonly Account[]) =>
    projectMonths({
      entries: data.entries,
      overrides: data.overrides,
      accounts: opening,
      months,
      categories: data.categories,
      feed: data.feed,
    })

  /** The accounts as the last projected month leaves them. */
  const carried = (): readonly Account[] => {
    const closing = projected.at(-1)?.closingBalances
    if (closing === undefined) return accounts
    return accounts.map((account) => ({
      ...account,
      openingBalanceCents: closing[account.id] ?? account.openingBalanceCents,
    }))
  }

  return {
    span(from, to) {
      // Nothing lands before the first entry: those months only carry the opening balances.
      if (first === null || to < first) return project(monthRange(from, to), accounts)
      const last = projected.at(-1)?.month
      const next = last === undefined ? first : addMonths(last, 1)
      if (next <= to) projected.push(...project(monthRange(next, to), carried()))
      const before = from < first ? project(monthRange(from, addMonths(first, -1)), accounts) : []
      return [...before, ...projected.filter((m) => m.month <= to)]
    },
  }
}

/** The sheet target for the occurrence a landing belongs to. */
export function targetFor(
  data: Pick<LedgerData, 'overrides'> & { payments?: readonly OccurrencePayment[] },
  landing: Landing,
): EditTarget {
  const id = landing.entry.id
  return {
    entry: landing.entry,
    overrides: data.overrides.filter((o) => o.entryId === id),
    month: landing.competence,
    landing,
    paidOn:
      data.payments === undefined
        ? undefined
        : (paymentFor(landing, data.payments)?.paidOn ?? null),
  }
}

/** Distinct tags across entries, sorted. */
export function distinctTags(entries: readonly Pick<Entry, 'tags'>[]): string[] {
  return [...new Set(entries.flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}
