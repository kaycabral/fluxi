import 'server-only'

import { rows } from '@/db'
import { isoDayOf } from '@/features/ledger/core/format'
import { monthToDate, type Month } from '@/features/ledger/core/month'
import { amountFor, dayFor, occursIn } from '@/features/ledger/core/occurrence'
import { landedBy, landingDate } from '@/features/ledger/core/payments'
import { isOver, isRepeating } from '@/features/ledger/core/repeat-change'
import type { EntryFields } from '@/features/ledger/core/schemas'
import {
  applyScopedEdit,
  endSeriesBefore,
  resignForKind,
  shiftStart,
  type EditScope,
  type OccurrencePatch,
  type SeriesState,
} from '@/features/ledger/core/scoped-edit'
import { isHollow } from '@/features/ledger/core/series'
import type { AccountType, Entry, EntryOverride } from '@/features/ledger/core/types'
import { isUniqueViolation } from '@cbrl/supabase'
import { randomUUID } from 'node:crypto'
import { updateBankEntry } from './bank-entry.write'
import {
  applyChanges,
  entryRow,
  expectOf,
  loadPayments,
  paymentChanges,
  type EntryChanges,
} from './payments.write'
import { changeRepetition, entryFromFields, replaceSeries, seriesWrite } from './repeat.write'
import { owned, type Scope } from './scope-filter'
import {
  db,
  fail,
  guarded,
  loadSeries,
  ok,
  ScopeError,
  undoable,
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

/**
 * Create an entry, each occurrence up to `paidUntil` paid on its own date
 * (null = nothing paid yet). Idempotent on `id`: a replay is a no-op.
 */
export async function createEntry(
  scope: Scope,
  id: string,
  fields: EntryFields,
  paidUntil: string | null = null,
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
    const entry = entryFromFields(id, fields)
    const paid = paidUntil === null ? [] : landedBy(entry, paidUntil)
    try {
      // Its undo removes it: nothing of it existed before.
      const undo = await applyChanges(client, scope, {
        undo: { capture: [], add: [id] },
        insert_entries: [entryRow(entry)],
        upsert_payments: paid.map((landing) => ({
          entry_id: id,
          month: monthToDate(landing.competence),
          paid_on: landingDate(landing),
        })),
      })
      return undo === null ? ok : undoable(undo)
    } catch (error) {
      // The id exists but is invisible: another user's (or space's) entry.
      if (isUniqueViolation(error)) return fail('not_found')
      throw error
    }
  })
}

/** One that is over shows as off: saving it so changes nothing of how it repeated. */
const ruleOf = (entry: Entry) => ({
  recurrence: entry.recurrence,
  repeatEvery: entry.repeatEvery,
  monthBy: entry.monthBy,
  endMonth: entry.endMonth,
  subscription: entry.subscription ?? undefined,
})

function patchOf(state: SeriesState, month: Month, fields: EntryFields): OccurrencePatch {
  const patch: OccurrencePatch = {}
  if (fields.amountCents !== amountFor(state.entry, state.overrides, month))
    patch.amountCents = fields.amountCents
  if (fields.day !== dayFor(state.entry, state.overrides, month)) patch.day = fields.day
  return patch
}

const isEmpty = (patch: OccurrencePatch) =>
  patch.amountCents === undefined && patch.day === undefined

export type OccurrenceEdit = { month: Month; scope: EditScope | null }
/** Which occurrence is edited (none = the entry as a whole), and the viewer's day. */
export type EditContext = Partial<OccurrenceEdit> & { today?: string }

/**
 * Update an entry. Without `occurrence` (or for a non-recurring entry) every
 * field is replaced. With `occurrence` on a recurring entry, the series-level
 * fields (description, accounts, category, budget group, tags, recurrence) apply to the
 * series and an amount/day change on that occurrence goes through
 * {@link applyScopedEdit} with the given scope (`scope_required` without one).
 */
export async function updateEntry(
  scope: Scope,
  entryId: string,
  given: EntryFields,
  at: EditContext | null,
): Promise<WriteResult> {
  return guarded(async () => {
    const occurrence: OccurrenceEdit | null =
      at?.month === undefined ? null : { month: at.month, scope: at.scope ?? null }
    const loaded = await loadSeries(await db(scope), scope, entryId)
    if (loaded === null) return fail('not_found')
    const today = at?.today ?? isoDayOf(new Date())
    if (loaded.entry.fromBank) return updateBankEntry(scope, loaded, given, today)
    const subscription = given.subscription ?? loaded.entry.subscription ?? undefined
    const fields: EntryFields = {
      ...given,
      subscription,
      ...(isRepeating(loaded.entry) && given.recurrence === 'none' && isOver(loaded.entry, today)
        ? ruleOf(loaded.entry)
        : {}),
    }
    // A new kind re-signs the stored amounts (expense → income flips them; transfer is negative).
    const state = resignForKind(loaded, fields.kind)
    const newOverrides = state === loaded ? null : state.overrides
    const month = occurrence?.month ?? null
    const changed = await changeRepetition(scope, loaded, { state, fields, month, today })
    if (changed !== null) return changed

    if (occurrence === null || state.entry.recurrence === 'none') {
      return seriesWrite(scope, loaded, entryFromFields(entryId, fields), newOverrides)
    }

    if (!occursIn(state.entry, occurrence.month)) return fail('no_occurrence')
    const patch = patchOf(state, occurrence.month, fields)
    if (!isEmpty(patch) && occurrence.scope === null) return fail('scope_required')

    // A new month on the date moves the repetition's start by as many months.
    const moved = fields.startMonth
    const series: Entry = shiftStart(
      {
        ...entryFromFields(entryId, fields),
        // A split keeps, in its second half, where the series came from.
        repeatSource: state.entry.repeatSource,
        amountCents: state.entry.amountCents,
        day: state.entry.day,
        startMonth: state.entry.startMonth,
      },
      occurrence.month,
      moved,
    )
    if (!occursIn(series, moved)) throw new ScopeError('no_occurrence')
    if (isEmpty(patch) || occurrence.scope === null) {
      return seriesWrite(scope, loaded, series, newOverrides)
    }

    const next: SeriesState = { entry: series, overrides: state.overrides }
    const result = applyScopedEdit(
      next,
      { month: moved, patch, scope: occurrence.scope },
      randomUUID,
    )
    return replaceSeries(scope, loaded, result)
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
    if (!occursIn(state.entry, month)) return fail('no_occurrence')
    if (state.entry.recurrence === 'none') {
      return seriesWrite(scope, state, { ...state.entry, day }, null)
    }
    if (dayFor(state.entry, state.overrides, month) === day) return ok
    if (editScope === null) return fail('scope_required')
    const result = applyScopedEdit(state, { month, patch: { day }, scope: editScope }, randomUUID)
    return replaceSeries(scope, state, result)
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
        ...paymentChanges(payments, { entries: [entry], overrides }),
      })
    }

    if (month === entry.startMonth) return removeAll()
    const ended = endSeriesBefore(entry, month)
    const overrides = state.overrides.filter((o) => o.month < month)
    if (isHollow(ended, overrides)) return removeAll()
    return apply({
      update_entries: [entryRow(ended)],
      delete_overrides_from: [{ entry_id: entryId, month: monthToDate(month) }],
      ...paymentChanges(payments, { entries: [ended], overrides }),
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
  const found = await writeAccount(scope, input.id, input.archived, {
    name: input.name,
    type: input.type,
    opening_balance_cents: input.openingBalanceCents,
  })
  return found ? ok : fail('not_found')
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
 * counts nowhere (`archivedFilter`) and nothing is deleted. A connected one
 * keeps its bank link: the sync goes on, so it is up to date when it returns.
 */
export async function setAccountArchived(
  scope: Scope,
  input: { id: string; archived: boolean },
): Promise<WriteResult> {
  return (await writeAccount(scope, input.id, input.archived, {})) ? ok : fail('not_found')
}

/**
 * Deletes an account nothing uses: archived, or fed by a bank account without
 * movement, which keeps its name (`delete_unused_account`). There is no undo.
 */
export async function deleteUnusedAccount(scope: Scope, id: string): Promise<WriteResult> {
  return guarded(async () => {
    const { error } = await (
      await db(scope)
    ).rpc('delete_unused_account', { p_space_id: scope.spaceId, p_account_id: id })
    if (error) throw error
    return ok
  })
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
