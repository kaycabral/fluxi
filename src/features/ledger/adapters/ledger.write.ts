import 'server-only'

import { rows } from '@/db'
import { changesBankFields } from '@/features/ledger/core/bank-lock'
import { monthToDate, type Month } from '@/features/ledger/core/month'
import { amountFor, dayFor, occursIn } from '@/features/ledger/core/occurrence'
import { keepPartIds } from '@/features/ledger/core/payments'
import type { EntryFields } from '@/features/ledger/core/schemas'
import {
  applyScopedEdit,
  endSeriesBefore,
  resignForKind,
  sameSplit,
  shiftStart,
  type EditScope,
  type OccurrencePatch,
  type ScopedEditResult,
  type SeriesState,
} from '@/features/ledger/core/scoped-edit'
import type { AccountType, Entry, EntryOverride, EntryPart } from '@/features/ledger/core/types'
import { isUniqueViolation } from '@cbrl/supabase'
import { randomUUID } from 'node:crypto'
import {
  applyChanges,
  entryRow,
  expectOf,
  loadPayments,
  overrideRow,
  partRow,
  paymentChanges,
  type EntryChanges,
} from './payments.write'
import { owned, type Scope } from './scope-filter'
import {
  db,
  fail,
  guarded,
  loadSeries,
  ok,
  ScopeError,
  undoable,
  type LoadedSeries,
  type WriteResult,
} from './write-base'

/**
 * Write side of the ledger, through the Data API as the session user (RLS
 * keeps every statement to their rows). Every function takes the session
 * `scope` (user + active space) and filters by its space, so a foreign id is a
 * no-op (`not_found`); inserts that point at another space's
 * account/category are refused by the composite `(id, space_id)` foreign keys
 * (`invalid_reference`). A ledger action is computed here from the rows it
 * read and applied atomically by one `apply_entry_changes` call, which first
 * checks the entry did not change meanwhile (`stale`).
 */

export type { WriteFailure, WriteResult } from './write-base'

function entryFromFields(id: string, fields: EntryFields): Entry {
  return {
    id,
    kind: fields.kind,
    description: fields.description,
    amountCents: fields.amountCents,
    accountId: fields.accountId,
    toAccountId: fields.toAccountId,
    categoryId: fields.categoryId,
    budgetGroup: fields.budgetGroup,
    tags: fields.tags,
    startMonth: fields.startMonth,
    day: fields.day,
    recurrence: fields.recurrence,
    repeatEvery: fields.repeatEvery,
    monthBy: fields.monthBy,
    installments: fields.installments,
    endMonth: fields.endMonth,
    fromBank: false,
    merchantName: null,
  }
}

function partsFromFields(entryId: string, fields: EntryFields): EntryPart[] {
  return fields.parts.map((p, sort) => ({ id: randomUUID(), entryId, sort, ...p }))
}

/** Create an entry with its parts. Idempotent on `id`: a replay is a no-op. */
export async function createEntry(
  scope: Scope,
  id: string,
  fields: EntryFields,
): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const existing = await client
      .from('entries')
      .select('id')
      .eq('space_id', scope.spaceId)
      .eq('id', id)
      .maybeSingle()
    if (existing.error) throw existing.error
    // Replay of the same create: fine for its owner.
    if (existing.data !== null) return ok
    const parts = partsFromFields(id, fields)
    try {
      // Its undo removes it: nothing of it existed before.
      const undo = await applyChanges(client, scope, {
        undo: { capture: [], add: [id] },
        insert_entries: [entryRow(entryFromFields(id, fields))],
        replace_parts: parts.length > 0 ? [{ entry_id: id, parts: parts.map(partRow) }] : [],
      })
      return undo === null ? ok : undoable(undo)
    } catch (error) {
      // The id exists but is invisible: another user's (or space's) entry.
      if (isUniqueViolation(error)) return fail('not_found')
      throw error
    }
  })
}

/** The entries a scoped edit created (a series split): all but the edited one. */
const createdBy = (result: ScopedEditResult, entryId: string) =>
  result.entries.map((e) => e.id).filter((id) => id !== entryId)

function patchOf(
  state: SeriesState,
  month: Month,
  fields: EntryFields,
  parts: readonly EntryPart[],
): OccurrencePatch {
  const patch: OccurrencePatch = {}
  if (fields.amountCents !== amountFor(state.entry, state.overrides, month))
    patch.amountCents = fields.amountCents
  if (fields.parts.length === 0 && fields.day !== dayFor(state.entry, state.overrides, month))
    patch.day = fields.day
  if (!sameSplit(fields.parts, state.parts)) patch.parts = parts
  return patch
}

const isEmpty = (patch: OccurrencePatch) =>
  patch.amountCents === undefined && patch.day === undefined && patch.parts === undefined

/**
 * The changes that persist a scoped edit computed from `state` (whose entry is
 * the loaded row): the edited entry, its parts, the split entry with copies of
 * the parts, the overrides of the series, and the payments moved to the split
 * or no longer matching an occurrence.
 */
async function scopedEditChanges(
  scope: Scope,
  loaded: LoadedSeries,
  state: SeriesState,
  result: ScopedEditResult,
): Promise<EntryChanges> {
  const [edited, split] = result.entries
  if (edited === undefined) return {}
  const client = await db(scope)
  const payments = await loadPayments(client, scope, state.entry.id)
  const splitTarget =
    split === undefined
      ? null
      : {
          entry: split,
          parts: result.parts.filter((p) => p.entryId === split.id),
        }
  return {
    expect: expectOf(loaded),
    undo: { capture: [state.entry.id], add: createdBy(result, state.entry.id) },
    update_entries: [entryRow(edited)],
    insert_entries: split === undefined ? [] : [entryRow(split)],
    replace_parts: result.entries.map((e) => ({
      entry_id: e.id,
      parts: result.parts.filter((p) => p.entryId === e.id).map(partRow),
    })),
    replace_overrides: [{ entry_id: state.entry.id, overrides: result.overrides.map(overrideRow) }],
    ...paymentChanges(payments, state, splitTarget, result),
  }
}

/** The user's part of a bank entry: description, category, budget group and tags; anything else is refused. */
async function updateBankEntry(
  scope: Scope,
  loaded: LoadedSeries,
  fields: EntryFields,
): Promise<WriteResult> {
  if (changesBankFields(loaded.entry, fields) || loaded.parts.length > 0) {
    return fail('bank_locked')
  }
  const undo = await applyChanges(await db(scope), scope, {
    expect: expectOf(loaded),
    undo: { capture: [loaded.entry.id], add: [] },
    update_entries: [
      entryRow({
        ...loaded.entry,
        description: fields.description,
        categoryId: fields.categoryId,
        budgetGroup: fields.budgetGroup,
        tags: fields.tags,
      }),
    ],
  })
  return undo === null ? ok : undoable(undo)
}

/** Final state of the entry after a whole-series write, for the payments it keeps. */
async function seriesWrite(
  scope: Scope,
  loaded: LoadedSeries,
  entry: Entry,
  options: { parts: readonly EntryPart[] | null; overrides: readonly EntryOverride[] | null },
): Promise<WriteResult> {
  const client = await db(scope)
  const payments = await loadPayments(client, scope, entry.id)
  const parts = options.parts ?? loaded.parts
  const overrides = options.overrides ?? loaded.overrides
  const finalState: SeriesState = { entry, parts, overrides }
  const undo = await applyChanges(client, scope, {
    expect: expectOf(loaded),
    undo: { capture: [entry.id], add: [] },
    update_entries: [entryRow(entry)],
    ...(options.overrides === null
      ? {}
      : {
          replace_overrides: [
            { entry_id: entry.id, overrides: options.overrides.map(overrideRow) },
          ],
        }),
    ...(options.parts === null
      ? {}
      : { replace_parts: [{ entry_id: entry.id, parts: options.parts.map(partRow) }] }),
    ...paymentChanges(payments, finalState, null, {
      entries: [entry],
      parts: [...parts],
      overrides: [...overrides],
    }),
  })
  return undo === null ? ok : undoable(undo)
}

export type OccurrenceEdit = { month: Month; scope: EditScope | null }

/**
 * Update an entry. Without `occurrence` (or for a non-recurring entry) every
 * field is replaced. With `occurrence` on a recurring entry, the series-level
 * fields (description, accounts, category, budget group, tags, recurrence) apply to the
 * series and an amount/day/split change on that occurrence goes through
 * {@link applyScopedEdit} with the given scope (`scope_required` without one;
 * a new split cannot apply to one month: `split_needs_series`).
 */
export async function updateEntry(
  scope: Scope,
  entryId: string,
  fields: EntryFields,
  occurrence: OccurrenceEdit | null,
): Promise<WriteResult> {
  return guarded(async () => {
    const loaded = await loadSeries(await db(scope), scope, entryId)
    if (loaded === null) return fail('not_found')
    if (loaded.entry.fromBank) return updateBankEntry(scope, loaded, fields)
    // A new kind re-signs the stored amounts (expense → income flips them; transfer is negative).
    const state = resignForKind(loaded, fields.kind)
    const resigned = state !== loaded
    const parts = keepPartIds(partsFromFields(entryId, fields), state.parts)

    if (occurrence === null || state.entry.recurrence === 'none') {
      return seriesWrite(scope, loaded, entryFromFields(entryId, fields), {
        parts,
        overrides: resigned ? state.overrides : null,
      })
    }

    if (!occursIn(state.entry, occurrence.month)) return fail('no_occurrence')
    const patch = patchOf(state, occurrence.month, fields, parts)
    if (!isEmpty(patch) && occurrence.scope === null) return fail('scope_required')
    if (patch.parts !== undefined && occurrence.scope === 'one') {
      return fail('split_needs_series')
    }

    // A new month on the date moves the repetition's start by as many months.
    const moved = fields.startMonth
    const series: Entry = shiftStart(
      {
        ...entryFromFields(entryId, fields),
        amountCents: state.entry.amountCents,
        day: state.entry.day,
        startMonth: state.entry.startMonth,
      },
      occurrence.month,
      moved,
    )
    if (!occursIn(series, moved)) throw new ScopeError('no_occurrence')
    if (isEmpty(patch) || occurrence.scope === null) {
      return seriesWrite(scope, loaded, series, {
        parts: null,
        overrides: resigned ? state.overrides : null,
      })
    }

    const next: SeriesState = { entry: series, parts: state.parts, overrides: state.overrides }
    const result = applyScopedEdit(
      next,
      { month: moved, patch, scope: occurrence.scope },
      randomUUID,
    )
    const undo = await applyChanges(
      await db(scope),
      scope,
      await scopedEditChanges(scope, loaded, next, result),
    )
    return undo === null ? ok : undoable(undo)
  })
}

/** Move one occurrence to another day (the timeline's inline day input). */
export async function changeOccurrenceDay(
  scope: Scope,
  input: { entryId: string; month: Month; day: number; scope: EditScope | null },
): Promise<WriteResult> {
  return guarded(async () => {
    const { entryId, month, day, scope: editScope } = input
    const state = await loadSeries(await db(scope), scope, entryId)
    if (state === null) return fail('not_found')
    if (state.entry.fromBank) return fail('bank_locked')
    if (!occursIn(state.entry, month) || state.parts.length > 0) return fail('no_occurrence')
    if (state.entry.recurrence === 'none') {
      return seriesWrite(scope, state, { ...state.entry, day }, { parts: null, overrides: null })
    }
    if (dayFor(state.entry, state.overrides, month) === day) return ok
    if (editScope === null) return fail('scope_required')
    const result = applyScopedEdit(state, { month, patch: { day }, scope: editScope }, randomUUID)
    const undo = await applyChanges(
      await db(scope),
      scope,
      await scopedEditChanges(scope, state, state, result),
    )
    return undo === null ? ok : undoable(undo)
  })
}

/**
 * Delete an entry, or part of a recurring series from the occurrence of
 * `month`: `one` skips that occurrence, `future` ends the series before it
 * (deleting it when `month` is the start), `all` deletes the entry.
 */
export async function deleteEntry(
  scope: Scope,
  entryId: string,
  occurrence: { month: Month; scope: EditScope } | null,
): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const state = await loadSeries(client, scope, entryId)
    if (state === null) return fail('not_found')
    if (state.entry.fromBank) return fail('bank_locked')
    const { entry } = state
    const apply = async (changes: EntryChanges) => {
      const undo = await applyChanges(client, scope, {
        expect: expectOf(state),
        undo: { capture: [entryId], add: [] },
        ...changes,
      })
      return undo === null ? ok : undoable(undo)
    }
    const removeAll = () => apply({ delete_entries: [entryId] })
    if (occurrence === null || entry.recurrence === 'none' || occurrence.scope === 'all')
      return removeAll()
    const { month, scope: editScope } = occurrence
    if (!occursIn(entry, month)) return fail('no_occurrence')
    const payments = await loadPayments(client, scope, entryId)

    if (editScope === 'one') {
      const skipped: EntryOverride = {
        entryId,
        month,
        amountCents: null,
        day: null,
        skipped: true,
        deleted: true,
      }
      const overrides = [...state.overrides.filter((o) => o.month !== month), skipped]
      return apply({
        skip_occurrences: [{ entry_id: entryId, month: monthToDate(month) }],
        ...paymentChanges(payments, { ...state, overrides }, null, {
          entries: [entry],
          parts: [...state.parts],
          overrides,
        }),
      })
    }

    if (month === entry.startMonth) return removeAll()
    const ended = endSeriesBefore(entry, month)
    const overrides = state.overrides.filter((o) => o.month < month)
    return apply({
      update_entries: [entryRow(ended)],
      delete_overrides_from: [{ entry_id: entryId, month: monthToDate(month) }],
      ...paymentChanges(payments, { entry: ended, parts: state.parts, overrides }, null, {
        entries: [ended],
        parts: [...state.parts],
        overrides,
      }),
    })
  })
}

/** Create a bank at the end of the list. Idempotent on `id`. */
export async function createBank(
  scope: Scope,
  input: { id: string; name: string },
): Promise<WriteResult> {
  const client = await db(scope)
  const last = await client
    .from('banks')
    .select('sort')
    .eq('space_id', scope.spaceId)
    .order('sort', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (last.error) throw last.error
  const { error } = await client
    .from('banks')
    .upsert(
      { id: input.id, ...owned(scope), name: input.name, sort: (last.data?.sort ?? -1) + 1 },
      { onConflict: 'id', ignoreDuplicates: true },
    )
  if (error && !isUniqueViolation(error)) throw error
  return ok
}

export async function updateBank(
  scope: Scope,
  input: { id: string; name: string },
): Promise<WriteResult> {
  const { data, error } = await (
    await db(scope)
  )
    .from('banks')
    .update({ name: input.name })
    .eq('space_id', scope.spaceId)
    .eq('id', input.id)
    .select('id')
  if (error) throw error
  return data.length === 0 ? fail('not_found') : ok
}

export type AccountInput = {
  id: string
  bankId: string
  name: string
  type: AccountType
  openingBalanceCents: number
}

/** Create an account in one of the user's banks. Idempotent on `id`. */
export async function createAccount(scope: Scope, input: AccountInput): Promise<WriteResult> {
  return guarded(async () => {
    const { error } = await (await db(scope)).from('accounts').upsert(
      {
        id: input.id,
        ...owned(scope),
        bank_id: input.bankId,
        name: input.name,
        type: input.type,
        opening_balance_cents: input.openingBalanceCents,
      },
      { onConflict: 'id', ignoreDuplicates: true },
    )
    if (error && !isUniqueViolation(error)) throw error
    return ok
  })
}

/**
 * Archive (`archived`) or bring back the account, keeping the original archive
 * time when it stays archived; `fields` are written along. False = not the scope's.
 */
async function writeAccount(
  scope: Scope,
  id: string,
  archived: boolean,
  fields: { name?: string; type?: AccountType; opening_balance_cents?: number },
): Promise<boolean> {
  const client = await db(scope)
  const current = await client
    .from('accounts')
    .select('archived_at')
    .eq('space_id', scope.spaceId)
    .eq('id', id)
    .maybeSingle()
  if (current.error) throw current.error
  if (current.data === null) return false
  const archivedAt = archived ? (current.data.archived_at ?? new Date().toISOString()) : null
  const { data, error } = await client
    .from('accounts')
    .update({ ...fields, archived_at: archivedAt })
    .eq('space_id', scope.spaceId)
    .eq('id', id)
    .select('id')
  if (error) throw error
  return data.length > 0
}

export async function updateAccount(
  scope: Scope,
  input: Omit<AccountInput, 'bankId'> & { archived: boolean },
): Promise<WriteResult> {
  if (input.archived && (await isConnected(scope, input.id))) return fail('account_connected')
  const found = await writeAccount(scope, input.id, input.archived, {
    name: input.name,
    type: input.type,
    opening_balance_cents: input.openingBalanceCents,
  })
  return found ? ok : fail('not_found')
}

/** Whether a bank feed is mapped to the account (it cannot be archived then). */
async function isConnected(scope: Scope, accountId: string): Promise<boolean> {
  const { data, error } = await (
    await db(scope)
  )
    .from('bank_feed_accounts')
    .select('id')
    .eq('space_id', scope.spaceId)
    .eq('account_id', accountId)
    .limit(1)
  if (error) throw error
  return data.length > 0
}

/** Rename one of the space's accounts. */
export async function renameAccount(
  scope: Scope,
  input: { id: string; name: string },
): Promise<WriteResult> {
  const { data, error } = await (
    await db(scope)
  )
    .from('accounts')
    .update({ name: input.name })
    .eq('space_id', scope.spaceId)
    .eq('id', input.id)
    .select('id')
  if (error) throw error
  return data.length === 0 ? fail('not_found') : ok
}

/**
 * Archive (or bring back) one of the space's accounts. An archived account
 * leaves the pickers and the timeline; its entries and balance still count
 * (history is never rewritten). A connected account is refused: unmap first.
 */
export async function setAccountArchived(
  scope: Scope,
  input: { id: string; archived: boolean },
): Promise<WriteResult> {
  if (input.archived && (await isConnected(scope, input.id))) return fail('account_connected')
  return (await writeAccount(scope, input.id, input.archived, {})) ? ok : fail('not_found')
}

/**
 * "Inverter entrada/saída" on a bank-owned single entry: flips its direction
 * and its feed transaction's, which keeps the flip through every later sync
 * (`bank_transactions.sign_flipped`). Toggle: flipping again undoes it.
 * Workaround for a source reporting an outflow as an inflow (BTG "devolução
 * de Pix enviada" via Pluggy); remove once the source is fixed.
 */
export async function flipBankEntrySign(
  scope: Scope,
  entryId: string,
  today: string,
): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const outcome = rows(
      await client.rpc('flip_bank_entry_sign', { p_entry_id: entryId, p_today: today }),
    )
    return outcome === 'ok' ? ok : fail('not_found')
  })
}
