import 'server-only'

import { rows } from '@/db'
import { forecastMarks, type ForecastMarks } from '@/features/ledger/core/forecast'
import type { LedgerBlock, LedgerHistory } from '@/features/ledger/core/history'
import { monthFromDate, monthToDate, type Month } from '@/features/ledger/core/month'
import type { OccurrencePayment } from '@/features/ledger/core/payments'
import { NO_CATEGORY, searchWords, type SearchQuery } from '@/features/ledger/core/search'
import type { Entry, EntryOverride } from '@/features/ledger/core/types'
import type { FoundLedger, LedgerRows } from '@/features/ledger/core/view'
import { viewerDb } from '@/lib/db'
import { z } from 'zod'
import { entryFromRow, toOverride } from './ledger.repo'
import type { Scope } from './scope-filter'

/**
 * The ledger in windows (`ledger_window`, `ledger_open_bills`) and what a
 * search finds in all of it (`ledger_search`): each call is
 * one statement, so what it returns is one snapshot, in one round trip and
 * past the Data API's `max_rows`. The JSON is checked here, at the edge.
 */

const entryRow = z.object({
  id: z.string(),
  kind: z.enum(['income', 'expense', 'transfer']),
  description: z.string(),
  amount_cents: z.number().int(),
  account_id: z.string(),
  to_account_id: z.string().nullable(),
  category_id: z.string().nullable(),
  budget_group: z.string().nullable(),
  tags: z.array(z.string()),
  start_month: z.string(),
  day: z.number().int(),
  recurrence: z.enum(['none', 'monthly', 'yearly']),
  repeat_every: z.number().int(),
  month_by: z.enum(['day', 'weekday', 'last_weekday']),
  end_month: z.string().nullable(),
  from_bank: z.boolean(),
  merchant_name: z.string().nullable(),
  counterparty_name: z.string().nullable(),
  counterparty_document: z.string().nullable(),
  occurred_at: z.string().nullable(),
  bank_order: z.number().int().nullable(),
  bank_description: z.string().nullable(),
  repeat_source: z.string().nullable(),
  subscription: z.boolean().nullable(),
  series_id: z.string().nullable(),
})

const rowsShape = z.object({
  entries: z.array(entryRow),
  overrides: z.array(
    z.object({
      entry_id: z.string(),
      month: z.string(),
      amount_cents: z.number().int().nullable(),
      day: z.number().int().nullable(),
      skipped: z.boolean(),
      deleted: z.boolean(),
    }),
  ),
  payments: z.array(
    z.object({
      entry_id: z.string(),
      month: z.string(),
      paid_on: z.string(),
    }),
  ),
})

const foundShape = rowsShape.extend({ connected_account_ids: z.array(z.string()) })

const windowShape = rowsShape.extend({
  first_month: z.string().nullable(),
  connected_account_ids: z.array(z.string()),
  balances: z.array(
    z.object({
      account_id: z.string(),
      cents: z.number().int(),
      first_day: z.string().nullable(),
    }),
  ),
})

function mapRows(raw: z.infer<typeof rowsShape>): {
  entries: Entry[]
  overrides: EntryOverride[]
  payments: OccurrencePayment[]
} {
  return {
    entries: raw.entries.map(entryFromRow),
    overrides: raw.overrides.map(toOverride),
    payments: raw.payments.map((p) => ({
      entryId: p.entry_id,
      month: monthFromDate(p.month),
      paidOn: p.paid_on,
    })),
  }
}

function historyOf(raw: z.infer<typeof windowShape>, since: Month): LedgerHistory {
  return {
    since,
    first: raw.first_month === null ? null : monthFromDate(raw.first_month),
    balances: raw.balances.map((b) => ({
      accountId: b.account_id,
      cents: b.cents,
      firstDay: b.first_day,
    })),
  }
}

async function readWindow(scope: Scope, from: Month, before?: Month) {
  const client = await viewerDb(scope.userId)
  return windowShape.parse(
    rows(
      await client.rpc('ledger_window', {
        p_space_id: scope.spaceId,
        p_from: monthToDate(from),
        ...(before === undefined ? {} : { p_before: monthToDate(before) }),
      }),
    ),
  )
}

/** The ledger from `since` on (the whole future too) and the balances before it. */
export async function loadLedgerWindow(
  scope: Scope,
  since: Month,
): Promise<LedgerRows & { connectedAccountIds: string[]; history: LedgerHistory }> {
  const raw = await readWindow(scope, since)
  return {
    ...mapRows(raw),
    connectedAccountIds: raw.connected_account_ids,
    history: historyOf(raw, since),
  }
}

/** The older block `[from, before)`: its plain entries and the balances before it. */
export async function loadLedgerBlock(
  scope: Scope,
  from: Month,
  before: Month,
): Promise<LedgerBlock> {
  const raw = await readWindow(scope, from, before)
  const { entries, payments } = mapRows(raw)
  return { before, entries, payments, history: historyOf(raw, from) }
}

/** What can still be unpaid in `[from, to]`, independent of the window a screen loads. */
export async function loadOpenBills(scope: Scope, from: Month, to: Month): Promise<LedgerRows> {
  const client = await viewerDb(scope.userId)
  return mapRows(
    rowsShape.parse(
      rows(
        await client.rpc('ledger_open_bills', {
          p_space_id: scope.spaceId,
          p_from: monthToDate(from),
          p_to: monthToDate(to),
        }),
      ),
    ),
  )
}

const forecastsShape = rowsShape.omit({ entries: true }).extend({
  coverage: z.array(
    z.object({ account_id: z.string(), covered_from: z.string(), seen_on: z.string() }),
  ),
  forecasts: z.array(entryRow.extend({ created_on: z.string() })),
  bank: z.array(entryRow),
})

/** Which forecasts of the connected accounts gave way to the bank, as of `today` (`core/forecast.ts`). */
export async function loadForecastMarks(scope: Scope, today: string): Promise<ForecastMarks> {
  const client = await viewerDb(scope.userId)
  const raw = forecastsShape.parse(
    rows(await client.rpc('ledger_forecasts', { p_space_id: scope.spaceId, p_today: today })),
  )
  const { overrides, payments } = mapRows({ ...raw, entries: [] })
  return forecastMarks(
    {
      coverage: raw.coverage.map((c) => ({
        accountId: c.account_id,
        coveredFrom: c.covered_from,
        seenOn: c.seen_on,
      })),
      forecasts: raw.forecasts.map((row) => ({ ...entryFromRow(row), createdOn: row.created_on })),
      overrides,
      payments,
      bank: raw.bank.map(entryFromRow),
    },
    today,
  )
}

const uuids = (ids: readonly string[]) => ids.filter((id) => z.uuid().safeParse(id).success)
const monthStart = (day: string) => (day === '' ? undefined : `${day.slice(0, 7)}-01`)
/** The main category to keep; `''` = only what has no category. */
function categoryGroupParam(filter: string): string | undefined {
  if (filter === NO_CATEGORY) return ''
  return filter.startsWith('g:') ? filter.slice(2) : undefined
}
const orOmitted = (value: string) => (value === '' ? undefined : value)

/**
 * Every entry of the ledger that can match `query`, with its overrides
 * and payments; the core decides which occurrences do (`searchOccurrences`).
 * An id that is not one is left out here and matches nothing there.
 */
export async function searchLedger(scope: Scope, query: SearchQuery): Promise<FoundLedger> {
  const client = await viewerDb(scope.userId)
  const words = searchWords(query.text)
  const raw = foundShape.parse(
    rows(
      await client.rpc('ledger_search', {
        p_space_id: scope.spaceId,
        p_words: words.map((word) => word.text),
        // -1 = not a value (no amount is negative there).
        p_cents_from: words.map((word) => word.cents?.from ?? -1),
        p_cents_to: words.map((word) => word.cents?.to ?? -1),
        p_from: monthStart(query.from),
        p_to: monthStart(query.to),
        p_kind: query.kind === '' ? undefined : query.kind,
        p_bank_ids: uuids(query.banks),
        p_account_ids: uuids(query.accounts),
        p_category_id: uuids([query.category])[0],
        p_category_group: categoryGroupParam(query.category),
        p_budget_group: orOmitted(query.budgetGroup),
        p_tag: orOmitted(query.tag),
        p_from_bank: query.origin === '' ? undefined : query.origin === 'bank',
        // Something marked may still not be paid (`settledPayments`): the core tells.
        p_paid: query.status === 'paid' ? true : undefined,
      }),
    ),
  )
  return { ...mapRows(raw), connectedAccountIds: raw.connected_account_ids }
}

/**
 * `text` with each word the ledger never says changed for the nearest one it
 * does (a typo); null when that changes nothing.
 */
export async function similarText(scope: Scope, text: string): Promise<string | null> {
  const words = searchWords(text).map((word) => word.text)
  const client = await viewerDb(scope.userId)
  const near = rows(
    await client.rpc('ledger_similar_words', { p_space_id: scope.spaceId, p_words: words }),
  )
  return near.join(' ') === words.join(' ') ? null : near.join(' ')
}
