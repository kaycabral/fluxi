import type { EditTarget } from './entry-form'
import { accountsBefore, type LedgerHistory } from './history'
import { addMonths, diffMonths, monthRange, type Month } from './month'
import type { Landing } from './occurrence'
import { paymentFor, type OccurrencePayment } from './payments'
import { firstLandingMonth, projectMonths, type FeedRule, type MonthResult } from './projection'
import type { Account, Bank, BudgetGroup, Category, Entry, EntryOverride, EntryPart } from './types'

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
  parts: EntryPart[]
  overrides: EntryOverride[]
  payments: OccurrencePayment[]
  /** Bank-fed accounts and today: planned past occurrences on them do not count. */
  feed: FeedRule
  /** What came before the loaded months; omitted = the whole ledger is here. */
  history?: LedgerHistory
}

/** The ledger's own rows, without the reference data around them. */
export type LedgerRows = Pick<LedgerData, 'entries' | 'parts' | 'overrides' | 'payments'>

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
    parts: data.parts,
    overrides: data.overrides,
    accounts: accountsBefore(data),
    months: monthRange(start, to),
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

  const project = (months: Month[], opening: Account[]) =>
    projectMonths({
      entries: data.entries,
      parts: data.parts,
      overrides: data.overrides,
      accounts: opening,
      months,
      feed: data.feed,
    })

  /** The accounts as the last projected month leaves them. */
  const carried = (): Account[] => {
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
  data: Pick<LedgerData, 'parts' | 'overrides'> & { payments?: readonly OccurrencePayment[] },
  landing: Landing,
): EditTarget {
  const id = landing.entry.id
  return {
    entry: landing.entry,
    parts: data.parts.filter((p) => p.entryId === id),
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

/** `n/N` for an installment occurrence, null otherwise. */
export function installmentLabel(landing: Landing): string | null {
  const { entry } = landing
  if (entry.recurrence !== 'installments' || entry.installments === null) return null
  return `${diffMonths(entry.startMonth, landing.competence) + 1}/${entry.installments}`
}
