import { forecastLandings, NO_FORECAST_MARKS, type ForecastMarks } from './forecast'
import { inflowReader, type Inflow, type InflowCategory } from './inflow'
import { byMoment } from './moment'
import { isoDate, monthRange, type Month } from './month'
import type { Landing } from './occurrence'
import type { Account, Entry, EntryOverride } from './types'

export type Balances = Record<string, number>

/** Month totals over every account (benefit accounts included). */
export type MonthTotals = {
  /** Only what is categorized as income: what the budget is measured against. */
  incomeCents: number
  /** All the money that came in but refunds: income, loans received, not categorized yet… */
  inflowCents: number
  /** The part of `inflowCents` without a category. */
  unclassifiedCents: number
  expenseCents: number
  /** Money in minus expenses; transfers only move money between accounts. */
  netCents: number
  /** Expense entries per budget group key (transfers never consume a budget group). */
  byBudgetGroup: Record<string, number>
  /** Expense entries without a budget group. */
  unallocatedCents: number
}

export type MonthResult = {
  month: Month
  /** Ordered by day and by the bank's time; without a time, inflows first, then input order. */
  landings: Landing[]
  /**
   * What moves the balance in the month, on the day it does: `landings`, but with
   * what still waits for the bank on today (`Landing.dueOn`).
   */
  counted: Landing[]
  totals: MonthTotals
  openingBalances: Balances
  closingBalances: Balances
}

export type ProjectionInput = {
  entries: readonly Entry[]
  overrides: readonly EntryOverride[]
  /**
   * Archived accounts have no influence at all (see {@link archivedFilter}).
   * `archived` omitted = active.
   */
  accounts: readonly (Pick<Account, 'id' | 'openingBalanceCents'> &
    Partial<Pick<Account, 'archived'>>)[]
  /**
   * Months to project. Balances accumulate from each account's opening balance
   * in ascending order, so for correct balances the range must be contiguous
   * and start at or before the first month any entry lands in
   * ({@link firstLandingMonth}).
   */
  months: readonly Month[]
  /**
   * Tell income from the rest of the money in ({@link inflowReader}); omitted =
   * all of it is unclassified, which is fine where only balances matter.
   */
  categories?: readonly InflowCategory[]
  /** Which forecasts gave way to the bank; omitted = every planned occurrence counts. */
  feed?: FeedRule
}

/**
 * Accounts with a mapped bank feed. Their opening balance is set by the sync so
 * that it plus the bank's own entries gives the bank's balance today; what the
 * user added by hand counts like anywhere else and is made up for in the
 * opening balance (see {@link anchoredAccounts}).
 */
export type FeedRule = {
  connectedAccountIds: readonly string[]
  /** `YYYY-MM-DD`. */
  today: string
  /** The forecasts the bank already answered for, and those it still owes. */
  forecasts?: ForecastMarks
}

/**
 * Archived accounts are out of every view, for all time, until unarchived (a
 * view rule; nothing is deleted): their opening balance and balance are not
 * projected and an entry counts only while it touches an active account. A
 * transfer between an active and an archived account keeps only the active
 * side (its balance moves; transfers are never income or expense anyway).
 * Returns whether an entry touches an active account.
 */
export function archivedFilter(
  accounts: readonly Partial<Pick<Account, 'id' | 'archived'>>[],
): (entry: Pick<Entry, 'accountId' | 'toAccountId'>) => boolean {
  const archived = new Set(accounts.filter((a) => a.archived === true).map((a) => a.id))
  if (archived.size === 0) return () => true
  return ({ accountId, toAccountId }) =>
    !archived.has(accountId) || (toAccountId !== null && !archived.has(toAccountId))
}

/** Inflows (positive amounts) before outflows on the same day. */
const kindOrder = (landing: Landing) => (landing.amountCents > 0 ? 0 : 1)

function orderLandings(landings: Landing[]): Landing[] {
  return landings
    .map((landing, index) => ({ landing, index }))
    .sort(
      (a, b) =>
        a.landing.day - b.landing.day ||
        byMoment(a.landing, b.landing) ||
        kindOrder(a.landing) - kindOrder(b.landing) ||
        (a.landing.entry.bankOrder ?? 0) - (b.landing.entry.bankOrder ?? 0) ||
        a.index - b.index,
    )
    .map(({ landing }) => landing)
}

/**
 * Signed effect of a landing on one account. Amounts are signed from the
 * source account's point of view (negative = money leaves it); a transfer's
 * destination gets the opposite.
 */
export function effectOn(landing: Landing, accountId: string): number {
  const { entry, amountCents } = landing
  if (entry.kind === 'transfer') {
    return (
      (entry.accountId === accountId ? amountCents : 0) -
      (entry.toAccountId === accountId ? amountCents : 0)
    )
  }
  return entry.accountId === accountId ? amountCents : 0
}

/**
 * Totals in magnitudes: money in is the signed sum of its amounts (reversals
 * reduce it), expenses the negated sum of expense amounts. Refunds, whether an
 * expense that brings money back or money in under a spending category, reduce
 * expenses and may take a budget group below zero; consumers clamp only when
 * displaying.
 */
function totalsOf(
  landings: readonly Landing[],
  inflowOf: (categoryId: string | null) => Inflow,
): MonthTotals {
  const totals: MonthTotals = {
    incomeCents: 0,
    inflowCents: 0,
    unclassifiedCents: 0,
    expenseCents: 0,
    netCents: 0,
    byBudgetGroup: {},
    unallocatedCents: 0,
  }
  const spend = (cents: number, budgetGroup: string | null) => {
    totals.expenseCents += cents
    if (budgetGroup === null) totals.unallocatedCents += cents
    else totals.byBudgetGroup[budgetGroup] = (totals.byBudgetGroup[budgetGroup] ?? 0) + cents
  }
  for (const { entry, amountCents } of landings) {
    if (entry.kind === 'expense') spend(-amountCents, entry.budgetGroup)
    if (entry.kind !== 'income') continue
    const inflow = inflowOf(entry.categoryId)
    if (inflow.type === 'refund') {
      spend(-amountCents, inflow.budgetGroup)
      continue
    }
    totals.inflowCents += amountCents
    if (inflow.type === 'income') totals.incomeCents += amountCents
    if (inflow.type === 'unclassified') totals.unclassifiedCents += amountCents
  }
  totals.netCents = totals.inflowCents - totals.expenseCents
  return totals
}

/** Moves every account but the `archived` ones (unknown accounts start at zero). */
function applyToBalances(
  balances: Map<string, number>,
  landings: readonly Landing[],
  archived: ReadonlySet<string>,
): void {
  const move = (accountId: string, cents: number) => {
    if (!archived.has(accountId)) balances.set(accountId, (balances.get(accountId) ?? 0) + cents)
  }
  for (const landing of landings) {
    const { entry } = landing
    move(entry.accountId, effectOn(landing, entry.accountId))
    if (entry.toAccountId !== null) move(entry.toAccountId, effectOn(landing, entry.toAccountId))
  }
}

/**
 * First month anything of `entries` can land in (a series' start month), or
 * null without entries: the projection must start there for balances that
 * accumulate over every entry.
 */
export function firstLandingMonth(entries: readonly Pick<Entry, 'startMonth'>[]): Month | null {
  let first: Month | null = null
  for (const { startMonth } of entries) if (first === null || startMonth < first) first = startMonth
  return first
}

/**
 * The active entries that can land in a month, in input order. A one-off
 * entry only lands in its own month: a long history is mostly those, so each
 * month looks at its own few and not at the whole ledger.
 */
function entriesByMonth(input: ProjectionInput): (month: Month) => Entry[] {
  const everyMonth: [number, Entry][] = []
  const own = new Map<Month, [number, Entry][]>()
  input.entries.filter(archivedFilter(input.accounts)).forEach((entry, index) => {
    if (entry.recurrence !== 'none') everyMonth.push([index, entry])
    else {
      const month = own.get(entry.startMonth)
      if (month === undefined) own.set(entry.startMonth, [[index, entry]])
      else month.push([index, entry])
    }
  })
  return (month) =>
    [...everyMonth, ...(own.get(month) ?? [])].sort(([a], [b]) => a - b).map(([, entry]) => entry)
}

/**
 * The accounts with the opening balance of the bank-fed ones made up for what
 * the user added by hand up to today: the sync only counts the bank's entries,
 * so without this a hand-made copy of a bank transaction would move today's
 * balance away from the bank's.
 */
export function anchoredAccounts<A extends Pick<Account, 'id' | 'openingBalanceCents'>>(
  accounts: readonly A[],
  ledger: Pick<ProjectionInput, 'entries' | 'overrides'>,
  feed: FeedRule,
): readonly A[] {
  const connected = new Set(feed.connectedAccountIds)
  if (connected.size === 0) return accounts
  const manual = ledger.entries.filter(
    (e) =>
      !e.fromBank &&
      (connected.has(e.accountId) || (e.toAccountId !== null && connected.has(e.toAccountId))),
  )
  const first = firstLandingMonth(manual)
  const last = feed.today.slice(0, 7)
  if (first === null || first > last) return accounts
  const moved = new Map<string, number>()
  const inMonth = entriesByMonth({ ...ledger, entries: manual, accounts: [], months: [] })
  const landings = forecastLandings(ledger, feed.forecasts ?? NO_FORECAST_MARKS, feed.today)
  for (const month of monthRange(first, last)) {
    for (const landing of landings(inMonth(month), month).counted) {
      // What waits for the bank is on top of its balance.
      if (landing.dueOn === undefined && isoDate(landing.month, landing.day) <= feed.today)
        applyToBalances(moved, [landing], NONE)
    }
  }
  return accounts.map((account) =>
    connected.has(account.id)
      ? {
          ...account,
          openingBalanceCents: account.openingBalanceCents - (moved.get(account.id) ?? 0),
        }
      : account,
  )
}

const NONE: ReadonlySet<string> = new Set()

/** Month-by-month totals and per-account balances. */
export function projectMonths(input: ProjectionInput): MonthResult[] {
  const archived = new Set(input.accounts.filter((a) => a.archived === true).map((a) => a.id))
  const balances = new Map(
    input.accounts.filter((a) => !archived.has(a.id)).map((a) => [a.id, a.openingBalanceCents]),
  )
  const snapshot = (): Balances => Object.fromEntries(balances)
  const inMonth = entriesByMonth(input)
  const inflowOf = inflowReader(input.categories ?? [])
  const landingsOf = forecastLandings(
    input,
    input.feed?.forecasts ?? NO_FORECAST_MARKS,
    // Only the forecasts still waiting for the bank look at the date.
    input.feed?.today ?? '1970-01-01',
    archivedFilter(input.accounts),
  )

  return [...input.months].sort().map((month) => {
    const found = landingsOf(inMonth(month), month)
    const landings = orderLandings(found.landings)
    const counted = found.counted === found.landings ? landings : orderLandings(found.counted)
    const openingBalances = snapshot()
    applyToBalances(balances, counted, archived)
    return {
      month,
      landings,
      counted,
      totals: totalsOf(landings, inflowOf),
      openingBalances,
      closingBalances: snapshot(),
    }
  })
}

export type DailyRow = {
  landing: Landing
  effectCents: number
  balanceAfterCents: number
}

export type DailyBalance = {
  rows: DailyRow[]
  openingCents: number
  closingCents: number
  minBalanceCents: number
  /** Day the minimum is first reached (1 when it is the opening balance). */
  minDay: number
}

/**
 * Day-by-day running balance of a set of accounts (all accounts when
 * `accountIds` is null) within a month.
 */
export function dailyBalance(
  result: MonthResult,
  accountIds: readonly string[] | null,
): DailyBalance {
  const opening = result.openingBalances
  // Accounts missing from the balances (archived) never count.
  const ids = (accountIds ?? Object.keys(opening)).filter((id) => id in opening)
  const touches = (landing: Landing) =>
    ids.includes(landing.entry.accountId) ||
    (landing.entry.toAccountId !== null && ids.includes(landing.entry.toAccountId))

  const openingCents = ids.reduce((sum, id) => sum + (opening[id] ?? 0), 0)
  let running = openingCents
  let minBalanceCents = openingCents
  let minDay = 1
  const rows: DailyRow[] = []
  for (const landing of result.counted) {
    if (!touches(landing)) continue
    const effectCents = ids.reduce((sum, id) => sum + effectOn(landing, id), 0)
    running += effectCents
    rows.push({ landing, effectCents, balanceAfterCents: running })
    if (running < minBalanceCents) {
      minBalanceCents = running
      minDay = landing.day
    }
  }
  return { rows, openingCents, closingCents: running, minBalanceCents, minDay }
}
