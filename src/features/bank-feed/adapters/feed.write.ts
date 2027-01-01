import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../../db/database.types.ts'
import type { FeedAccountRow, FeedTransactionRow } from '../core/feed.ts'

/**
 * Write side of the bank feed. {@link syncFeedAccount} replaces, in one
 * transaction (`public.bank_sync_feed_account`), the stored copy of ONE
 * external account with what the source returned now: upsert of the account
 * and of every transaction by external id, then removal of the transactions
 * the source no longer returns (pending ones that settled under a new id,
 * reversals) — but only from `coveredFrom` on: Open Finance exposes a rolling
 * 12-month window, so older rows are history the source simply stopped
 * serving and are kept forever. The user's mapping onto a fluxi account is
 * never touched. Of the holder only its kind (`holder_type`) and, for a
 * company, a keyed hash (`holder_key`) are stored. Every statement is scoped
 * by the user and the space the connection is routed to (`bank_feed_items`).
 *
 * Runtime-agnostic (supabase-js + relative imports with extensions): the
 * `pluggy-sync` Edge Function (Deno) imports this exact module with the
 * project's secret key; only `service_role` may execute the `bank_sync_*`
 * functions.
 */

export type SyncClient = SupabaseClient<Database>

export type SyncCounts = { upserted: number; removed: number }

export type FeedSnapshot = {
  source: string
  account: FeedAccountRow
  transactions: readonly FeedTransactionRow[]
  /** First date (YYYY-MM-DD) the source still serves; older rows are never removed. */
  coveredFrom: string
}

/** Who owns the feed and the space its connection is routed to. */
export type FeedScope = { userId: string; spaceId: string }

const accountColumns = (a: FeedAccountRow) => ({
  external_id: a.externalId,
  item_id: a.itemId,
  institution: a.institution,
  name: a.name,
  type: a.type,
  subtype: a.subtype,
  balance_cents: a.balanceCents,
  number_hint: a.numberHint,
  card_status: a.cardStatus,
  holder_type: a.holderType,
  holder_key: a.holderKey,
})

const transactionColumns = (t: FeedTransactionRow) => ({
  external_id: t.externalId,
  date: t.date,
  amount_cents: t.amountCents,
  description: t.description,
  status: t.status,
  category: t.category,
  operation_type: t.operationType,
  installment_number: t.installmentNumber,
  total_installments: t.totalInstallments,
  bill_month: t.billMonth,
  merchant_name: t.merchantName,
  merchant_category: t.merchantCategory,
  counterparty_name: t.counterpartyName,
  party_key: t.partyKey,
  counterparty_document: t.counterpartyDocument,
  merchant_mcc: t.merchantMcc,
  occurred_at: t.occurredAt,
  bank_order: t.bankOrder,
})

function isCounts(value: unknown): value is SyncCounts {
  return (
    typeof value === 'object' &&
    value !== null &&
    'upserted' in value &&
    typeof value.upserted === 'number' &&
    'removed' in value &&
    typeof value.removed === 'number'
  )
}

export async function syncFeedAccount(
  db: SyncClient,
  { userId, spaceId }: FeedScope,
  { source, account, transactions, coveredFrom }: FeedSnapshot,
): Promise<SyncCounts> {
  const { data, error } = await db.rpc('bank_sync_feed_account', {
    p_user: userId,
    p_space: spaceId,
    p_source: source,
    p_account: accountColumns(account),
    p_transactions: transactions.map(transactionColumns),
    p_covered_from: coveredFrom,
  })
  if (error) throw new Error(`bank_sync_feed_account failed: ${error.code} ${error.message}`)
  if (!isCounts(data)) throw new Error('bank_sync_feed_account returned an unexpected shape')
  return data
}

/** What `private.materialize_bank_feed` did, summed over the synced spaces. */
export type LedgerSummary = {
  removed: number
  transfers: number
  created: number
  updated: number
  anchored: number
  /** Bank transfers split back into singles (their pair lost the transfer signal). */
  split: number
  /** Bank entries a categorization rule classified. */
  categorized: number
  /** Bank entries named after the merchant (their bank description was generic). */
  named: number
}

export const EMPTY_LEDGER: LedgerSummary = {
  removed: 0,
  transfers: 0,
  created: 0,
  updated: 0,
  anchored: 0,
  split: 0,
  categorized: 0,
  named: 0,
}

/** The function's jsonb counters (every numeric key kept; the summed ones default to 0). */
function ledgerOf(value: unknown): LedgerSummary {
  const out: LedgerSummary & Record<string, number> = { ...EMPTY_LEDGER }
  if (typeof value !== 'object' || value === null) return out
  for (const [key, n] of Object.entries(value)) {
    if (typeof n === 'number') out[key] = n
  }
  return out
}

/**
 * Materialize `spaceId`'s mapped feed into its ledger and anchor the mapped
 * accounts' balances (`bank_sync_materialize` → `private.materialize_bank_feed`,
 * the only ledger write the sync can do).
 */
export async function materializeSpace(
  db: SyncClient,
  { userId, spaceId }: { userId: string; spaceId: string },
  today: string,
): Promise<LedgerSummary> {
  const { data, error } = await db.rpc('bank_sync_materialize', {
    p_user: userId,
    p_space: spaceId,
    p_today: today,
  })
  if (error) throw new Error(`bank_sync_materialize failed: ${error.code} ${error.message}`)
  return ledgerOf(data)
}
