import 'server-only'

import { rows } from '@/db'
import type { LedgerBlock, LedgerHistory } from '@/features/ledger/core/history'
import { monthFromDate, monthToDate, type Month } from '@/features/ledger/core/month'
import type { OccurrencePayment } from '@/features/ledger/core/payments'
import type { Entry, EntryOverride, EntryPart } from '@/features/ledger/core/types'
import type { LedgerRows } from '@/features/ledger/core/view'
import { viewerDb } from '@/lib/db'
import { z } from 'zod'
import { entryFromRow, toOverride, toPart } from './ledger.repo'
import type { Scope } from './scope-filter'

/**
 * The ledger in windows (`ledger_window`, `ledger_open_bills`): each call is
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
  recurrence: z.enum(['none', 'monthly', 'yearly', 'installments']),
  repeat_every: z.number().int(),
  month_by: z.enum(['day', 'weekday', 'last_weekday']),
  installments: z.number().int().nullable(),
  end_month: z.string().nullable(),
  from_bank: z.boolean(),
  merchant_name: z.string().nullable(),
  counterparty_name: z.string().nullable(),
  bank_description: z.string().nullable(),
})

const rowsShape = z.object({
  entries: z.array(entryRow),
  parts: z.array(
    z.object({
      id: z.string(),
      entry_id: z.string(),
      label: z.string(),
      bps: z.number().int(),
      day: z.number().int(),
      next_month: z.boolean(),
      sort: z.number().int(),
    }),
  ),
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
      part_id: z.string().nullable(),
      paid_on: z.string(),
    }),
  ),
})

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
  parts: EntryPart[]
  overrides: EntryOverride[]
  payments: OccurrencePayment[]
} {
  return {
    entries: raw.entries.map(entryFromRow),
    parts: raw.parts.map(toPart),
    overrides: raw.overrides.map(toOverride),
    payments: raw.payments.map((p) => ({
      entryId: p.entry_id,
      month: monthFromDate(p.month),
      partId: p.part_id,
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
