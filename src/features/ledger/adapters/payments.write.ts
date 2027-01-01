import 'server-only'

import { selectAll, type FluxiClient } from '@/db'
import { monthToDate } from '@/features/ledger/core/month'
import { isSkipped, occursIn } from '@/features/ledger/core/occurrence'
import {
  splitPayments,
  stalePayments,
  type OccurrencePayment,
  type PaymentKey,
} from '@/features/ledger/core/payments'
import type { ScopedEditResult } from '@/features/ledger/core/scoped-edit'
import type { Entry, EntryOverride } from '@/features/ledger/core/types'
import { toPayment } from './ledger.repo'
import type { Scope } from './scope-filter'
import {
  db,
  fail,
  guarded,
  loadSeries,
  ok,
  undoable,
  type LoadedSeries,
  type WriteResult,
} from './write-base'

/**
 * "Pago/recebido" writes, and the plumbing every ledger write shares: the
 * change set `apply_entry_changes` applies atomically ({@link EntryChanges})
 * and how an edit/delete keeps payments consistent ({@link paymentChanges}:
 * payments that no longer match an occurrence are dropped, a `future` split
 * takes the payments from its month on).
 */

type PaymentRow = OccurrencePayment & { id: string }

type EntryRowJson = {
  id: string
  kind: Entry['kind']
  description: string
  amount_cents: number
  account_id: string
  to_account_id: string | null
  category_id: string | null
  budget_group: string | null
  tags: string[]
  start_month: string
  day: number
  recurrence: Entry['recurrence']
  repeat_every: number
  month_by: Entry['monthBy']
  end_month: string | null
  repeat_source: Entry['repeatSource']
  subscription: boolean | null
}

type OverrideRowJson = {
  entry_id: string
  month: string
  amount_cents: number | null
  day: number | null
  skipped: boolean
  deleted: boolean
}

/** The change set of `apply_entry_changes` (see the migration for each key). */
export type EntryChanges = {
  expect?: { id: string; updated_at: string }[]
  undo?: { capture: string[]; add: string[] }
  delete_entries?: string[]
  insert_entries?: EntryRowJson[]
  update_entries?: EntryRowJson[]
  replace_overrides?: { entry_id: string; overrides: OverrideRowJson[] }[]
  link_series?: { entry_id: string; series_id: string }[]
  skip_occurrences?: { entry_id: string; month: string }[]
  delete_overrides_from?: { entry_id: string; month: string }[]
  delete_payments?: string[]
  move_payments?: { id: string; entry_id: string }[]
  upsert_payments?: { entry_id: string; month: string; paid_on: string }[]
}

export function entryRow(entry: Entry): EntryRowJson {
  return {
    id: entry.id,
    kind: entry.kind,
    description: entry.description,
    amount_cents: entry.amountCents,
    account_id: entry.accountId,
    to_account_id: entry.toAccountId,
    category_id: entry.categoryId,
    budget_group: entry.budgetGroup,
    tags: [...entry.tags],
    start_month: monthToDate(entry.startMonth),
    day: entry.day,
    recurrence: entry.recurrence,
    repeat_every: entry.repeatEvery,
    month_by: entry.monthBy,
    end_month: entry.endMonth === null ? null : monthToDate(entry.endMonth),
    repeat_source: entry.repeatSource ?? null,
    subscription: entry.subscription ?? null,
  }
}

export function overrideRow(override: EntryOverride): OverrideRowJson {
  return {
    entry_id: override.entryId,
    month: monthToDate(override.month),
    amount_cents: override.amountCents,
    day: override.day,
    skipped: override.skipped,
    deleted: override.deleted,
  }
}

/** The version of the loaded entry the change was computed from. */
export const expectOf = (loaded: LoadedSeries) => [
  { id: loaded.entry.id, updated_at: loaded.updatedAt },
]

/** Applies `changes` in one transaction; the token of its "Desfazer" when it records one. */
export async function applyChanges(
  client: FluxiClient,
  scope: Scope,
  changes: EntryChanges,
): Promise<string | null> {
  const { data, error } = await client.rpc('apply_entry_changes', {
    p_space_id: scope.spaceId,
    p_changes: changes,
  })
  if (error) throw error
  // The function returns null when the change records no undo.
  return typeof data === 'string' ? data : null
}

/** Every payment of the entry. */
export async function loadPayments(
  client: FluxiClient,
  scope: Scope,
  entryId: string,
): Promise<PaymentRow[]> {
  const found = await selectAll((from, to) =>
    client
      .from('occurrence_payments')
      .select('*')
      .eq('space_id', scope.spaceId)
      .eq('entry_id', entryId)
      .order('id')
      .range(from, to),
  )
  return found.map(toPayment)
}

/**
 * How `payments` (of the edited entry, read before the change) follow it to
 * the `final` entries: a `future` split moves the ones from its month on to the
 * new entry, and every payment that no longer matches an occurrence (month gone
 * or skipped) is deleted.
 */
export function paymentChanges(
  payments: readonly PaymentRow[],
  final: ScopedEditResult,
): Pick<EntryChanges, 'delete_payments' | 'move_payments'> {
  const [edited, split] = final.entries
  const moved =
    edited === undefined || split === undefined
      ? payments
      : splitPayments(payments, {
          fromEntryId: edited.id,
          toEntryId: split.id,
          month: split.startMonth,
        })
  const stale = new Set(
    final.entries.flatMap((entry) => stalePayments(entry, final.overrides, moved).map((p) => p.id)),
  )
  return {
    delete_payments: [...stale],
    move_payments: moved
      .filter((p) => p.entryId !== edited?.id && !stale.has(p.id))
      .map((p) => ({ id: p.id, entry_id: p.entryId })),
  }
}

/**
 * Mark an occurrence paid on `paidOn`. Idempotent: marking again only updates
 * the date. Refused (`no_occurrence`) when the entry has no such occurrence (a
 * skipped month too).
 */
export async function markOccurrencePaid(
  scope: Scope,
  input: PaymentKey & { paidOn: string },
): Promise<WriteResult> {
  return guarded(async () => {
    const { entryId, month, paidOn } = input
    const client = await db(scope)
    const state = await loadSeries(client, scope, entryId)
    if (state === null) return fail('not_found')
    // Always paid on the day it happened; the bank owns the status.
    if (state.entry.fromBank) return fail('bank_locked')
    if (!occursIn(state.entry, month) || isSkipped(state.entry, state.overrides, month))
      return fail('no_occurrence')
    const undo = await applyChanges(client, scope, {
      expect: expectOf(state),
      undo: { capture: [entryId], add: [] },
      upsert_payments: [{ entry_id: entryId, month: monthToDate(month), paid_on: paidOn }],
    })
    return undo === null ? ok : undoable(undo)
  })
}

/** Undo {@link markOccurrencePaid}. Idempotent; another user's payment is never touched. */
export async function unmarkOccurrencePaid(scope: Scope, input: PaymentKey): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const state = await loadSeries(client, scope, input.entryId)
    // Not this scope's entry: nothing to unmark, nothing to undo.
    if (state === null) return ok
    if (state.entry.fromBank) return fail('bank_locked')
    const { data, error } = await client
      .from('occurrence_payments')
      .select('id')
      .eq('space_id', scope.spaceId)
      .eq('entry_id', input.entryId)
      .eq('month', monthToDate(input.month))
      .maybeSingle()
    if (error) throw error
    // Not paid: nothing to unmark, nothing to undo.
    if (data === null) return ok
    const undo = await applyChanges(client, scope, {
      expect: expectOf(state),
      undo: { capture: [input.entryId], add: [] },
      delete_payments: [data.id],
    })
    return undo === null ? ok : undoable(undo)
  })
}
