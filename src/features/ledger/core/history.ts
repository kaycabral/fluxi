import type { CalendarViewMode } from './calendar-views'
import { shiftDate, viewMonths } from './calendar-views'
import { addMonths, type Month } from './month'
import { landingsIn } from './occurrence'
import type { OccurrencePayment } from './payments'
import { anchoredAccounts, effectOn } from './projection'
import type { Account, Entry } from './types'
import type { LedgerData } from './view'

/**
 * The ledger in windows, like a bank statement: the balance everything older
 * adds up to, then the transactions of the months on screen. Older months join
 * in blocks, in the background.
 *
 * Only plain entries (one-off, never adjusted) are ever left out:
 * everything with a rule (series, overrides) is always
 * loaded, so the rules live only in this core and not in the database too.
 */
export type LedgerHistory = {
  /** First month loaded in full; the plain entries before it are folded in `balances`. */
  since: Month
  /** Month of the ledger's very first entry; null without entries. */
  first: Month | null
  balances: readonly BalanceBefore[]
}

export type BalanceBefore = {
  accountId: string
  /** The opening balance plus every folded entry. */
  cents: number
  /** `YYYY-MM-DD` of the first folded entry; null when none is folded. */
  firstDay: string | null
}

/** An older block: the plain entries of `[history.since, before)` and the balances before them. */
export type LedgerBlock = {
  before: Month
  entries: Entry[]
  payments: OccurrencePayment[]
  history: LedgerHistory
}

/** Whether everything from `month` on is loaded. */
export function loadedFrom(data: Pick<LedgerData, 'history'>, month: Month): boolean {
  const { history } = data
  return (
    history === undefined ||
    history.since <= month ||
    history.first === null ||
    history.since <= history.first
  )
}

/**
 * The accounts, each opening at the balance the folded entries leave it with
 * (a bank-fed one made up for what was added by hand, see `anchoredAccounts`).
 */
export function accountsBefore(
  data: Pick<LedgerData, 'accounts' | 'history' | 'entries' | 'overrides' | 'feed'>,
): readonly Account[] {
  return anchoredAccounts(foldedAccounts(data), data, data.feed)
}

function foldedAccounts(data: Pick<LedgerData, 'accounts' | 'history'>): Account[] {
  if (data.history === undefined) return data.accounts
  const cents = new Map(data.history.balances.map((b) => [b.accountId, b.cents]))
  return data.accounts.map((account) => ({
    ...account,
    openingBalanceCents: cents.get(account.id) ?? account.openingBalanceCents,
  }))
}

/** First day a folded entry of the accounts `ids` (null = every active one) lands on. */
export function firstFoldedDay(
  data: Pick<LedgerData, 'accounts' | 'history'>,
  ids: readonly string[] | null,
): string | null {
  const active = new Set(data.accounts.filter((a) => !a.archived).map((a) => a.id))
  let first: string | null = null
  for (const { accountId, firstDay } of data.history?.balances ?? []) {
    if (firstDay === null || !active.has(accountId)) continue
    if (ids !== null && !ids.includes(accountId)) continue
    if (first === null || firstDay < first) first = firstDay
  }
  return first
}

/**
 * What `entries` (plain, past ones) move each account's folded balance by, as
 * `ledger_window` adds it up: on a bank-fed account only the bank's own count.
 */
function movedBy(entries: readonly Entry[], data: LedgerData): Map<string, number> {
  const connected = new Set(data.feed.connectedAccountIds)
  const moved = new Map<string, number>()
  for (const entry of entries) {
    for (const landing of landingsIn(entry, [], entry.startMonth)) {
      for (const id of [entry.accountId, entry.toAccountId]) {
        if (id === null || (!entry.fromBank && connected.has(id))) continue
        moved.set(id, (moved.get(id) ?? 0) + effectOn(landing, id))
      }
    }
  }
  return moved
}

/**
 * `data` with the older `block` in front. Null when they do not fit: something
 * changed between the two reads (an entry edited, deleted or moved, a sync), so
 * the older balances plus the block's entries no longer add up to the balances
 * `data` opens with. Then the ledger has to be read again, never mixed.
 */
export function withBlock(data: LedgerData, block: LedgerBlock): LedgerData | null {
  const { history } = data
  if (history === undefined || block.before !== history.since) return null
  const known = new Set(data.entries.map((e) => e.id))
  if (block.entries.some((e) => known.has(e.id))) return null

  const older = new Map(block.history.balances.map((b) => [b.accountId, b.cents]))
  const moved = movedBy(block.entries, data)
  const fits =
    older.size === history.balances.length &&
    history.balances.every(
      // An account the older read does not know adds up to NaN, never to `cents`.
      ({ accountId, cents }) =>
        (older.get(accountId) ?? Number.NaN) + (moved.get(accountId) ?? 0) === cents,
    )
  if (!fits) return null
  return {
    ...data,
    // Oldest first, as the database sends them (within a month, the block's come first).
    entries: [...block.entries, ...data.entries].sort((a, b) =>
      a.startMonth.localeCompare(b.startMonth),
    ),
    payments: [...block.payments, ...data.payments],
    history: block.history,
  }
}

/** The earlier, and the later, of two months. */
export const earlier = (a: Month, b: Month): Month => (a < b ? a : b)
const later = (a: Month, b: Month): Month => (a > b ? a : b)

/** Longest block asked for at once, and the shortest (no request per month walked). */
export const BLOCK_MONTHS = { min: 3, max: 12 } as const

/** First month of the next block on the way back to `target`; null when it is all there. */
export function nextBlockFrom(data: Pick<LedgerData, 'history'>, target: Month): Month | null {
  const { history } = data
  if (history === undefined || loadedFrom(data, target)) return null
  const { since, first } = history
  if (first === null) return null
  const wanted = earlier(target, addMonths(since, -BLOCK_MONTHS.min))
  return later(later(wanted, addMonths(since, -BLOCK_MONTHS.max)), first)
}

/** Older than any ledger: the whole history, block by block. */
export const EVERYTHING: Month = '1900-01'

/**
 * How far back the calendar keeps loaded, in the background: a couple of steps
 * behind the view (so "Anterior" never waits) and the current year (so the
 * year view opens at once).
 */
export function calendarTarget(view: CalendarViewMode, date: string, today: string): Month {
  const { from } = viewMonths(view, date)
  const behind =
    view === 'year' || view === 'schedule'
      ? viewMonths(view, shiftDate(view, date, -1)).from
      : addMonths(from, -2)
  const yearStart = `${today.slice(0, 4)}-01`
  return behind < yearStart ? behind : yearStart
}
