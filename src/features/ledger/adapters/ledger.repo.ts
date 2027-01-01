import 'server-only'

import { chunks, rows, selectAll, type FluxiClient, type Tables } from '@/db'
import { sortCategories } from '@/features/ledger/core/category-order'
import { knownInstant } from '@/features/ledger/core/moment'
import { addMonths, monthFromDate, monthToDate, type Month } from '@/features/ledger/core/month'
import type { OccurrencePayment } from '@/features/ledger/core/payments'
import type { SeriesRefs } from '@/features/ledger/core/series'
import type {
  Account,
  Bank,
  BudgetGroup,
  BudgetVersion,
  Category,
  Entry,
  EntryOverride,
  RepeatSource,
} from '@/features/ledger/core/types'
import { isBudgetGroupColor } from '@/features/ledger/core/types'
import { viewerDb } from '@/lib/db'
import type { Scope } from './scope-filter'

/**
 * Read side of the ledger, through the Data API as the session user (RLS keeps
 * every row to them). Every query also filters by `scope.spaceId`: there is no
 * read across spaces in this module. Lists are read page by page
 * (`selectAll`), never cut at the Data API's `max_rows`.
 */

export type MonthWindow = { from: Month; to: Month }

/** Earliest month a window can start at: loading from it reads every entry up to `to`. */
export const EPOCH: Month = '1900-01'

export type LedgerSnapshot = {
  banks: Bank[]
  accounts: Account[]
  categories: Category[]
  budgetGroups: BudgetGroup[]
  entries: Entry[]
  overrides: EntryOverride[]
  payments: OccurrencePayment[]
  /** Fluxi accounts a bank feed is mapped to. */
  connectedAccountIds: string[]
}

const db = (scope: Scope) => viewerDb(scope.userId)

const monthOrNull = (value: string | null) => (value === null ? null : monthFromDate(value))
type EntryRow = Tables<'entries'>

/** An `entries` row with what the bank adds (`entry_bank_info`). */
export type BankEntryRow = EntryRow & {
  from_bank: boolean
  merchant_name: string | null
  counterparty_name?: string | null
  counterparty_document?: string | null
  occurred_at?: string | null
  bank_order?: number | null
  /** The bank's own description (the entry's may be the user's name). */
  bank_description?: string | null
  /** Who the other party is, by document (`party_key`); null = unknown. */
  party_key?: string | null
}

type BankInfo = {
  merchant: string | null
  counterparty: string | null
  document: string | null
  occurredAt: string | null
  order: number | null
  description: string | null
  party: string | null
}

function entryQuery(client: FluxiClient, scope: Scope) {
  return client.from('entries').select('*').eq('space_id', scope.spaceId)
}

type EntryQuery = ReturnType<typeof entryQuery>

/**
 * The scope's entries matching `filter`, oldest first, each with whether it
 * was materialized from a bank transaction and the merchant Pluggy identified
 * for it (extra information only: the description stays the bank's).
 */
export async function loadEntryRows(
  client: FluxiClient,
  scope: Scope,
  filter: (query: EntryQuery) => EntryQuery = (query) => query,
): Promise<BankEntryRow[]> {
  const entries = await selectAll((from, to) =>
    filter(entryQuery(client, scope))
      .order('start_month')
      .order('created_at')
      .order('id')
      .range(from, to),
  )
  if (entries.length === 0) return []
  const info = await bankInfo(client, scope, entries.length === 1 ? entries.map((e) => e.id) : null)
  return entries.map((e) => {
    const bank = info.get(e.id)
    return {
      ...e,
      from_bank: bank !== undefined,
      merchant_name: bank?.merchant ?? null,
      counterparty_name: bank?.counterparty ?? null,
      counterparty_document: bank?.document ?? null,
      occurred_at: bank?.occurredAt ?? null,
      bank_order: bank?.order ?? null,
      bank_description: bank?.description ?? null,
      party_key: bank?.party ?? null,
    }
  })
}

/** Merchant and counterparty (or null) of each bank-materialized entry of the scope; `ids` narrows it down. */
async function bankInfo(
  client: FluxiClient,
  scope: Scope,
  ids: readonly string[] | null,
): Promise<Map<string, BankInfo>> {
  const found = await selectAll((from, to) => {
    const query = client
      .from('entry_bank_info')
      .select(
        'entry_id, merchant_name, counterparty_name, counterparty_document, bank_description, party_key, occurred_at, bank_order',
      )
      .eq('space_id', scope.spaceId)
    return (ids === null ? query : query.in('entry_id', [...ids])).order('entry_id').range(from, to)
  })
  const info = new Map<string, BankInfo>()
  for (const row of found) {
    if (row.entry_id === null) continue
    info.set(row.entry_id, {
      merchant: row.merchant_name,
      counterparty: row.counterparty_name,
      document: row.counterparty_document,
      occurredAt: row.occurred_at,
      order: row.bank_order,
      description: row.bank_description,
      party: row.party_key,
    })
  }
  return info
}

/** What repeats, by id: the `series` of `LedgerRefs`. */
export async function listSeries(scope: Scope): Promise<SeriesRefs> {
  const client = await db(scope)
  const found = await selectAll((from, to) =>
    client
      .from('entries')
      .select('id, subscription, recurrence, repeat_every, month_by, start_month, day, end_month')
      .eq('space_id', scope.spaceId)
      .in('recurrence', ['monthly', 'yearly'])
      .order('id')
      .range(from, to),
  )
  return Object.fromEntries(
    found.map((r) => [
      r.id,
      {
        subscription: r.subscription === true,
        recurrence: r.recurrence,
        repeatEvery: r.repeat_every,
        monthBy: r.month_by,
        startMonth: monthFromDate(r.start_month),
        day: r.day,
        endMonth: monthOrNull(r.end_month),
      },
    ]),
  )
}

/** The columns {@link entryFromRow} reads: all of a row but its ownership and dates. */
type EntryColumns = Omit<BankEntryRow, 'user_id' | 'space_id' | 'created_at' | 'updated_at'>

function repeatSourceOf(value: string | null): RepeatSource | null {
  return value === 'marked' || value === 'detected' || value === 'bill' ? value : null
}

export function entryFromRow(r: EntryColumns): Entry {
  return {
    id: r.id,
    kind: r.kind,
    description: r.description,
    amountCents: r.amount_cents,
    accountId: r.account_id,
    toAccountId: r.to_account_id,
    categoryId: r.category_id,
    budgetGroup: r.budget_group,
    tags: r.tags,
    startMonth: monthFromDate(r.start_month),
    day: r.day,
    recurrence: r.recurrence,
    repeatEvery: r.repeat_every,
    monthBy: r.month_by,
    endMonth: monthOrNull(r.end_month),
    fromBank: r.from_bank,
    merchantName: r.merchant_name,
    counterpartyName: r.counterparty_name ?? null,
    counterpartyDocument: r.counterparty_document ?? null,
    occurredAt: knownInstant(r.occurred_at),
    bankOrder: r.bank_order ?? null,
    bankDescription: r.bank_description ?? null,
    repeatSource: repeatSourceOf(r.repeat_source),
    subscription: r.subscription,
    seriesId: r.series_id,
  }
}

export function toOverride(
  r: Pick<
    Tables<'entry_overrides'>,
    'entry_id' | 'month' | 'amount_cents' | 'day' | 'skipped' | 'deleted'
  >,
): EntryOverride {
  return {
    entryId: r.entry_id,
    month: monthFromDate(r.month),
    amountCents: r.amount_cents,
    day: r.day,
    skipped: r.skipped,
    deleted: r.deleted,
  }
}

export function toPayment(r: Tables<'occurrence_payments'>): OccurrencePayment & { id: string } {
  return {
    id: r.id,
    entryId: r.entry_id,
    month: monthFromDate(r.month),
    paidOn: r.paid_on,
  }
}

export async function listBanks(scope: Scope): Promise<Bank[]> {
  const client = await db(scope)
  const found = await selectAll((from, to) =>
    client
      .from('banks')
      .select('*')
      .eq('space_id', scope.spaceId)
      .order('sort')
      .order('name')
      .order('id')
      .range(from, to),
  )
  return found.map((r) => ({
    id: r.id,
    name: r.name,
    sort: r.sort,
    archived: r.archived_at !== null,
  }))
}

export async function listAccounts(scope: Scope): Promise<Account[]> {
  const client = await db(scope)
  const found = await selectAll((from, to) =>
    client
      .from('accounts')
      .select('*')
      .eq('space_id', scope.spaceId)
      .order('name')
      .order('id')
      .range(from, to),
  )
  return found.map((r) => ({
    id: r.id,
    bankId: r.bank_id,
    name: r.name,
    type: r.type,
    openingBalanceCents: r.opening_balance_cents,
    archived: r.archived_at !== null,
  }))
}

export async function listCategories(scope: Scope): Promise<Category[]> {
  const client = await db(scope)
  const found = await selectAll((from, to) =>
    client
      .from('categories')
      .select('*')
      .eq('space_id', scope.spaceId)
      .order('sort')
      .order('group_name')
      .order('name')
      .order('id')
      .range(from, to),
  )
  return sortCategories(
    found.map((r) => ({
      id: r.id,
      groupName: r.group_name,
      name: r.name,
      defaultBudgetGroup: r.default_budget_group,
      archived: r.archived_at !== null,
      emoji: r.emoji,
    })),
  )
}

/** Every budget group of `scope`, archived ones included, in the user's order. */
export async function listBudgetGroups(scope: Scope): Promise<BudgetGroup[]> {
  const client = await db(scope)
  const found = rows(
    await client
      .from('budget_groups')
      .select('*')
      .eq('space_id', scope.spaceId)
      .order('sort')
      .order('created_at'),
  )
  return found.map((r) => ({
    key: r.key,
    name: r.name,
    // The database holds the same list: the fallback only narrows the type.
    color: isBudgetGroupColor(r.color) ? r.color : 'violet',
    goal: r.goal === 'minimum' ? 'minimum' : 'limit',
    sort: r.sort,
    archived: r.archived_at !== null,
  }))
}

/** Budget versions of `scope`, oldest first, each with its targets. */
export async function listBudgetVersions(scope: Scope): Promise<BudgetVersion[]> {
  const client = await db(scope)
  const [versions, targets] = await Promise.all([
    client.from('budget_versions').select('*').eq('space_id', scope.spaceId).order('starts_month'),
    client.from('budget_group_targets').select('*').eq('space_id', scope.spaceId),
  ])
  return rows(versions).map((version) => ({
    id: version.id,
    startsMonth: monthFromDate(version.starts_month),
    targets: Object.fromEntries(
      rows(targets)
        .filter((t) => t.version_id === version.id)
        .map((t) => [t.budget_group, t.target_bps]),
    ),
  }))
}

/**
 * Entries that may land in `window`: started by its end and not ended before
 * the month preceding it (its occurrence may still wait for the bank, and then
 * lands in `from`). A superset; the core decides what actually lands.
 */
export async function listEntries(scope: Scope, window: MonthWindow): Promise<Entry[]> {
  const lookBack = monthToDate(addMonths(window.from, -1))
  const found = await loadEntryRows(await db(scope), scope, (query) =>
    query
      .lte('start_month', monthToDate(window.to))
      .or(`end_month.is.null,end_month.gte.${lookBack}`)
      .or(`recurrence.neq.none,start_month.gte.${lookBack}`),
  )
  return found.map(entryFromRow)
}

/** The months of the window's rows (plus the month before it, see {@link listEntries}). */
const windowBounds = (window: MonthWindow) => ({
  from: monthToDate(addMonths(window.from, -1)),
  to: monthToDate(window.to),
})

/** Overrides of `entryIds` for the window (plus the month before it, see {@link listEntries}). */
export async function listEntryOverrides(
  scope: Scope,
  entryIds: readonly string[],
  window: MonthWindow,
): Promise<EntryOverride[]> {
  if (entryIds.length === 0) return []
  const client = await db(scope)
  const bounds = windowBounds(window)
  const out: EntryOverride[] = []
  for (const ids of chunks(entryIds)) {
    const found = await selectAll((from, to) =>
      client
        .from('entry_overrides')
        .select('*')
        .eq('space_id', scope.spaceId)
        .in('entry_id', ids)
        .gte('month', bounds.from)
        .lte('month', bounds.to)
        .order('entry_id')
        .order('month')
        .range(from, to),
    )
    out.push(...found.map(toOverride))
  }
  return out
}

/** Payments of `entryIds` for the window (plus the month before it, see {@link listEntries}). */
export async function listOccurrencePayments(
  scope: Scope,
  entryIds: readonly string[],
  window: MonthWindow,
): Promise<OccurrencePayment[]> {
  if (entryIds.length === 0) return []
  const client = await db(scope)
  const bounds = windowBounds(window)
  const out: OccurrencePayment[] = []
  for (const ids of chunks(entryIds)) {
    const found = await selectAll((from, to) =>
      client
        .from('occurrence_payments')
        .select('*')
        .eq('space_id', scope.spaceId)
        .in('entry_id', ids)
        .gte('month', bounds.from)
        .lte('month', bounds.to)
        .order('entry_id')
        .order('month')
        .order('id')
        .range(from, to),
    )
    out.push(
      ...found.map(({ entry_id, month, paid_on }) => ({
        entryId: entry_id,
        month: monthFromDate(month),
        paidOn: paid_on,
      })),
    )
  }
  return out
}

/** Fluxi accounts of `scope` with a mapped bank feed (their past is the bank's). */
export async function listConnectedAccountIds(scope: Scope): Promise<string[]> {
  const client = await db(scope)
  const found = rows(
    await client
      .from('bank_feed_accounts')
      .select('account_id')
      .eq('space_id', scope.spaceId)
      .not('account_id', 'is', null),
  )
  const ids = found.flatMap((r) => (r.account_id === null ? [] : [r.account_id]))
  return [...new Set(ids)].sort()
}

/** How far back "the account used the most" looks, in months. */
const USUAL_MONTHS = 3

/** The live account with the most transactions lately; null = none. */
export async function usualAccountId(scope: Scope, today: string): Promise<string | null> {
  const client = await db(scope)
  const { data, error } = await client.rpc('usual_account', {
    p_space_id: scope.spaceId,
    p_since: monthToDate(addMonths(monthFromDate(today), -USUAL_MONTHS)),
  })
  if (error) throw error
  return data
}

/** Last 4 digits of the bank accounts / cards mapped onto each account of `scope`. */
export async function listConnectedNumberHints(scope: Scope): Promise<Record<string, string[]>> {
  const client = await db(scope)
  const found = rows(
    await client
      .from('bank_feed_accounts')
      .select('account_id, number_hint')
      .eq('space_id', scope.spaceId)
      .not('account_id', 'is', null)
      .not('number_hint', 'is', null),
  )
  const hints: Record<string, string[]> = {}
  for (const { account_id: accountId, number_hint: hint } of found) {
    if (accountId === null || hint === null) continue
    hints[accountId] = [...(hints[accountId] ?? []), hint].sort()
  }
  return hints
}

/** Everything the core needs to project `scope`'s ledger over `window`. */
export async function loadLedger(scope: Scope, window: MonthWindow): Promise<LedgerSnapshot> {
  const [bankRows, accountRows, categoryRows, budgetGroupRows, entryRows, connectedAccountIds] =
    await Promise.all([
      listBanks(scope),
      listAccounts(scope),
      listCategories(scope),
      listBudgetGroups(scope),
      listEntries(scope, window),
      listConnectedAccountIds(scope),
    ])
  const entryIds = entryRows.map((e) => e.id)
  const [overrides, payments] = await Promise.all([
    listEntryOverrides(scope, entryIds, window),
    listOccurrencePayments(scope, entryIds, window),
  ])
  return {
    banks: bankRows,
    accounts: accountRows,
    categories: categoryRows,
    budgetGroups: budgetGroupRows,
    entries: entryRows,
    overrides,
    payments,
    connectedAccountIds,
  }
}

/** Distinct tags across `scope`'s entries, sorted, for the form's tags autocomplete. */
export async function listTags(scope: Scope): Promise<string[]> {
  const client = await db(scope)
  const found = await selectAll((from, to) =>
    client
      .from('entries')
      .select('id, tags')
      .eq('space_id', scope.spaceId)
      .order('id')
      .range(from, to),
  )
  const tags = new Set(found.flatMap((r) => r.tags))
  return [...tags].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}
