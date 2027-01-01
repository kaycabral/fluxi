import 'server-only'

import { rows } from '@/db'
import { addMonths, isoDate, monthFromDate, type Month } from '@/features/ledger/core/month'
import { amountFor, dayFor } from '@/features/ledger/core/occurrence'
import { onConnected } from '@/features/ledger/core/payments'
import {
  goneByAfter,
  isOver,
  isRepeating,
  isSameRule,
  lastSettled,
  nextAfter,
  withoutMonths,
} from '@/features/ledger/core/repeat-change'
import type { EntryFields } from '@/features/ledger/core/schemas'
import type { ScopedEditResult, SeriesState } from '@/features/ledger/core/scoped-edit'
import { isHollow } from '@/features/ledger/core/series'
import type { Entry, EntryOverride } from '@/features/ledger/core/types'
import { randomUUID } from 'node:crypto'
import { listConnectedAccountIds } from './ledger.repo'
import {
  applyChanges,
  entryRow,
  expectOf,
  loadPayments,
  overrideRow,
  paymentChanges,
  type EntryChanges,
} from './payments.write'
import type { Scope } from './scope-filter'
import { db, ok, undoable, type LoadedSeries, type WriteResult } from './write-base'

/** How an entry made by hand is written whole, and what turning its repetition on or off writes. */

export function entryFromFields(id: string, fields: EntryFields): Entry {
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
    endMonth: fields.endMonth,
    subscription: fields.subscription ?? null,
    fromBank: false,
    merchantName: null,
  }
}

/**
 * The changes that persist a scoped edit computed from `loaded`: the edited
 * entry, the split entry, the overrides of the series, and the payments moved
 * to the split or no longer matching an occurrence.
 */
async function scopedEditChanges(
  scope: Scope,
  loaded: LoadedSeries,
  result: ScopedEditResult,
): Promise<EntryChanges> {
  const [edited, split] = result.entries
  if (edited === undefined) return {}
  const client = await db(scope)
  const payments = await loadPayments(client, scope, edited.id)
  return {
    expect: expectOf(loaded),
    undo: { capture: [edited.id], add: split === undefined ? [] : [split.id] },
    update_entries: [entryRow(edited)],
    insert_entries: split === undefined ? [] : [entryRow(split)],
    replace_overrides: [{ entry_id: edited.id, overrides: result.overrides.map(overrideRow) }],
    ...paymentChanges(payments, result),
  }
}

/** Writes the entry as a whole; `newOverrides` replace its overrides (null = they stay). */
export async function seriesWrite(
  scope: Scope,
  loaded: LoadedSeries,
  entry: Entry,
  newOverrides: readonly EntryOverride[] | null,
): Promise<WriteResult> {
  const client = await db(scope)
  const payments = await loadPayments(client, scope, entry.id)
  const undo = await applyChanges(client, scope, {
    expect: expectOf(loaded),
    undo: { capture: [entry.id], add: [] },
    update_entries: [entryRow(entry)],
    ...(newOverrides === null
      ? {}
      : {
          replace_overrides: [{ entry_id: entry.id, overrides: newOverrides.map(overrideRow) }],
        }),
    ...paymentChanges(payments, {
      entries: [entry],
      overrides: [...(newOverrides ?? loaded.overrides)],
    }),
  })
  return undo === null ? ok : undoable(undo)
}

/** `YYYY-MM-DD` of the bank's transactions linked to a series. */
export async function linkedCharges(scope: Scope, seriesId: string): Promise<string[]> {
  const client = await db(scope)
  const linked = rows(
    await client
      .from('entries')
      .select('start_month, day')
      .eq('space_id', scope.spaceId)
      .eq('series_id', seriesId),
  )
  return linked.map((row) => isoDate(monthFromDate(row.start_month), row.day))
}

/** The last month of a series that happened (`core/repeat-change.ts`); null = it is all ahead. */
export async function lastSettledOf(
  scope: Scope,
  { entry, overrides }: SeriesState,
  today: string,
): Promise<Month | null> {
  const [charges, payments, connected] = await Promise.all([
    linkedCharges(scope, entry.id),
    loadPayments(await db(scope), scope, entry.id),
    listConnectedAccountIds(scope),
  ])
  return lastSettled(entry, overrides, {
    today,
    connected: onConnected(entry, connected),
    charges,
    paid: payments.map((p) => p.month),
  })
}

/** The amount and day typed on the occurrence of `month`, as its own when the series' differ. */
function typedOn(state: SeriesState, month: Month, fields: EntryFields): EntryOverride[] {
  const { entry, overrides } = state
  const [amount, day] = [amountFor(entry, overrides, month), dayFor(entry, overrides, month)]
  if (fields.amountCents === amount && fields.day === day) return [...overrides]
  const typed = { amountCents: fields.amountCents, day: fields.day }
  return [
    ...overrides.filter((o) => o.month !== month),
    { entryId: entry.id, month, skipped: false, deleted: false, ...typed },
  ]
}

/** Persists a scoped edit, and says which series took over when it split. */
export async function replaceSeries(
  scope: Scope,
  loaded: LoadedSeries,
  result: ScopedEditResult,
): Promise<WriteResult> {
  const split = result.entries[1]
  const undo = await applyChanges(
    await db(scope),
    scope,
    await scopedEditChanges(scope, loaded, result),
  )
  return {
    ok: true,
    ...(undo === null ? {} : { undo }),
    ...(split === undefined ? {} : { split: split.id }),
  }
}

type RepetitionEdit = {
  state: SeriesState
  fields: EntryFields
  /** The occurrence in the form; null = the series as a whole. */
  month: Month | null
  today: string
}

/** The series under the words of the form, still with its own rule. */
function renamed(entry: Entry, typed: Entry, month: Month | null): Entry {
  return {
    ...typed,
    ...(month === null
      ? {}
      : { amountCents: entry.amountCents, startMonth: entry.startMonth, day: entry.day }),
    recurrence: entry.recurrence,
    repeatEvery: entry.repeatEvery,
    monthBy: entry.monthBy,
    endMonth: entry.endMonth,
    subscription: entry.subscription ?? null,
    repeatSource: entry.repeatSource ?? null,
  }
}

/** Off: what happened stays, up to its last month; all ahead = the one in the form stays, alone. */
function turnedOff(edit: RepetitionEdit, settled: Month | null): ScopedEditResult | 'nothing' {
  const { state, fields, month } = edit
  const typed = entryFromFields(state.entry.id, fields)
  if (settled === null) return { entries: [typed], overrides: [] }
  const kept = month !== null && month <= settled ? typedOn(state, month, fields) : state.overrides
  const overrides = kept.filter((o) => o.month <= settled)
  const entry = { ...renamed(state.entry, typed, month), endMonth: settled }
  // Only the bank's transaction that started it ever happened: it is there by itself.
  if (settled === entry.startMonth && isHollow(entry, overrides)) return 'nothing'
  return { entries: [entry], overrides }
}

/** Another rule: the old series ends where it got to, and the new one starts after it. */
function turnedInto(edit: RepetitionEdit, settled: Month | null): ScopedEditResult {
  const { state, fields, month, today } = edit
  const { entry, overrides } = state
  const typed = entryFromFields(entry.id, fields)
  const from = month ?? nextAfter(typed, today)?.slice(0, 7) ?? typed.startMonth
  const before = settled !== null && from <= settled ? addMonths(from, -1) : settled
  if (before === null || before < entry.startMonth) return { entries: [typed], overrides: [] }
  const next: Entry = {
    ...typed,
    id: randomUUID(),
    startMonth: month === null ? from : typed.startMonth,
  }
  const gone = isRepeating(next) ? goneByAfter(next, next.startMonth, today) : []
  return {
    entries: [{ ...renamed(entry, typed, month), endMonth: before }, next],
    overrides: [...overrides.filter((o) => o.month <= before), ...withoutMonths(next.id, gone)],
  }
}

/** On again: the same series goes on from today, without the months it was off. */
function turnedOnAgain({ state, fields, month, today }: RepetitionEdit): ScopedEditResult {
  const { entry, overrides } = state
  const typed = entryFromFields(entry.id, fields)
  const gone = goneByAfter({ ...entry, endMonth: null }, entry.endMonth ?? entry.startMonth, today)
  return {
    entries: [
      {
        ...renamed(entry, typed, month),
        endMonth: fields.endMonth,
        subscription: typed.subscription ?? null,
      },
    ],
    overrides: [
      ...(month === null ? overrides : typedOn(state, month, fields)),
      ...withoutMonths(entry.id, gone),
    ],
  }
}

/**
 * The form turned the repetition of an entry on, off, on again or into another
 * rule; null = none of it, a plain edit. What happened stays as it was: only
 * the occurrences still ahead come and go.
 */
export async function changeRepetition(
  scope: Scope,
  loaded: LoadedSeries,
  edit: RepetitionEdit,
): Promise<WriteResult | null> {
  const { state, fields, today } = edit
  const { entry, overrides } = state
  if (!isRepeating(entry)) {
    if (entry.recurrence !== 'none' || !isRepeating(fields)) return null
    const typed = entryFromFields(entry.id, fields)
    // What went by since is no forecast.
    const gone = goneByAfter(typed, typed.startMonth, today)
    return replaceSeries(scope, loaded, {
      entries: [typed],
      overrides: [...overrides, ...withoutMonths(entry.id, gone)],
    })
  }
  const over = isOver(entry, today)
  if (isSameRule(entry, fields)) {
    if (!over || fields.endMonth === entry.endMonth) return null
    return replaceSeries(scope, loaded, turnedOnAgain(edit))
  }
  const settled = over ? entry.endMonth : await lastSettledOf(scope, state, today)
  if (fields.recurrence !== 'none') return replaceSeries(scope, loaded, turnedInto(edit, settled))
  const left = turnedOff(edit, settled)
  if (left !== 'nothing') return replaceSeries(scope, loaded, left)
  const undo = await applyChanges(await db(scope), scope, {
    expect: expectOf(loaded),
    undo: { capture: [entry.id], add: [] },
    delete_entries: [entry.id],
  })
  return undo === null ? ok : undoable(undo)
}
