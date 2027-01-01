import 'server-only'

import type { FluxiClient } from '@/db'
import { changesBankFields } from '@/features/ledger/core/bank-lock'
import { addMonths, isoDate, monthToDate, type Month } from '@/features/ledger/core/month'
import { occursIn } from '@/features/ledger/core/occurrence'
import { goneByAfter, isOver, isRepeating, isSameRule } from '@/features/ledger/core/repeat-change'
import { forecastOf, seriesFrom, type RuleFields } from '@/features/ledger/core/repeat-from'
import type { EntryFields } from '@/features/ledger/core/schemas'
import { monthsBefore } from '@/features/ledger/core/series'
import type { Entry } from '@/features/ledger/core/types'
import { randomUUID } from 'node:crypto'
import { listEntries } from './ledger.repo'
import { applyChanges, entryRow, expectOf, type EntryChanges } from './payments.write'
import { lastSettledOf, linkedCharges } from './repeat.write'
import type { Scope } from './scope-filter'
import {
  db,
  fail,
  loadSeries,
  ok,
  undoable,
  type LoadedSeries,
  type WriteResult,
} from './write-base'

/** What the two switches of a bank transaction change besides the transaction. */
type SeriesChange = EntryChanges & { capture?: string[]; add?: string[] }

type Context = { client: FluxiClient; scope: Scope; today: string }

const ruleOf = ({ recurrence, repeatEvery, monthBy, endMonth }: EntryFields): RuleFields => ({
  recurrence,
  repeatEvery,
  monthBy,
  endMonth,
})

const skipped = (entryId: string, months: readonly Month[]) =>
  months.map((month) => ({ entry_id: entryId, month: monthToDate(month) }))

/** The repetition turned on: joins the forecast that already stands for it, else starts one on this transaction. */
async function startSeries(
  { client, scope, today }: Context,
  real: Entry,
  { rule, subscription }: { rule: RuleFields; subscription: boolean },
): Promise<SeriesChange> {
  const next = addMonths(today.slice(0, 7), 1)
  const planned = await listEntries(scope, { from: next, to: addMonths(next, 11) })
  const found = forecastOf({ ...real, ...rule }, planned, next)
  // Two bills of one company: the other already has its transaction this month.
  const charges = found === null ? [] : await linkedCharges(scope, found.id)
  const taken = charges.some((charge) => charge.startsWith(real.startMonth))
  const standing = found === null || taken ? null : await loadSeries(client, scope, found.id)
  if (standing !== null) {
    const { entry } = standing
    // A yearly one can only start a whole year before.
    const gained = occursIn({ ...entry, startMonth: real.startMonth }, entry.startMonth)
      ? monthsBefore(entry, real.startMonth)
      : []
    const latest = charges.every((charge) => charge < isoDate(real.startMonth, real.day))
    return {
      expect: expectOf(standing),
      capture: [entry.id],
      update_entries: [
        entryRow({
          ...entry,
          startMonth: gained[0] ?? entry.startMonth,
          amountCents: latest ? real.amountCents : entry.amountCents,
          subscription,
        }),
      ],
      // What the bank already told is no forecast.
      skip_occurrences: skipped(entry.id, gained),
      link_series: [{ entry_id: real.id, series_id: entry.id }],
    }
  }
  const id = randomUUID()
  const entry: Entry = { ...seriesFrom(real, rule), id, subscription }
  return {
    add: [id],
    insert_entries: [entryRow(entry)],
    skip_occurrences: skipped(id, [real.startMonth, ...goneByAfter(entry, real.startMonth, today)]),
    link_series: [{ entry_id: real.id, series_id: id }],
  }
}

/** The repetition turned off: a series the bank charged for months ends on the last one; one that never went on goes. */
async function endSeries({ scope, today }: Context, current: LoadedSeries): Promise<SeriesChange> {
  const { entry } = current
  const last = await lastSettledOf(scope, current, today)
  const base = { expect: expectOf(current), capture: [entry.id] }
  return last !== null && last > entry.startMonth
    ? { ...base, update_entries: [entryRow({ ...entry, endMonth: last })] }
    : { ...base, delete_entries: [entry.id] }
}

/** Another rule or end for the series, or on again: from this transaction on when how it repeats changes. */
function changeSeries(
  { today }: Context,
  real: Entry,
  { entry }: LoadedSeries,
  rule: RuleFields,
): { entry: Entry; gone: Month[] } {
  if (!isSameRule(entry, rule)) {
    const next = { ...entry, ...rule, startMonth: real.startMonth, day: real.day }
    return { entry: next, gone: [real.startMonth, ...goneByAfter(next, real.startMonth, today)] }
  }
  const next = { ...entry, endMonth: rule.endMonth }
  if (!isOver(entry, today)) return { entry: next, gone: [] }
  return { entry: next, gone: goneByAfter(next, entry.endMonth ?? entry.startMonth, today) }
}

async function seriesChange(
  context: Context,
  real: Entry,
  fields: EntryFields,
): Promise<SeriesChange> {
  if (real.kind === 'transfer' || fields.subscription === undefined) return {}
  const subscription = fields.subscription && real.kind === 'expense'
  const { client, scope, today } = context
  const current = real.seriesId == null ? null : await loadSeries(client, scope, real.seriesId)
  const rule = ruleOf(fields)
  const repeats = isRepeating(fields)
  if (current === null) return repeats ? startSeries(context, real, { rule, subscription }) : {}
  // One that is over is off already.
  if (!repeats) return isOver(current.entry, today) ? {} : endSeries(context, current)
  const { entry, gone } = changeSeries(context, real, current, rule)
  const before = current.entry
  const same =
    isSameRule(entry, before) &&
    entry.endMonth === before.endMonth &&
    (before.subscription ?? false) === subscription
  if (same) return {}
  return {
    expect: expectOf(current),
    capture: [entry.id],
    update_entries: [entryRow({ ...entry, subscription })],
    skip_occurrences: skipped(entry.id, gone),
  }
}

/**
 * The user's part of a bank entry: description, category, budget group and
 * tags, and whether it repeats (the series it belongs to, another entry).
 * Anything else is the bank's and refused. One write, one "Desfazer".
 */
export async function updateBankEntry(
  scope: Scope,
  loaded: LoadedSeries,
  fields: EntryFields,
  today: string,
): Promise<WriteResult> {
  if (changesBankFields(loaded.entry, fields)) return fail('bank_locked')
  const client = await db(scope)
  const real: Entry = {
    ...loaded.entry,
    description: fields.description,
    categoryId: fields.categoryId,
    budgetGroup: fields.budgetGroup,
    tags: fields.tags,
  }
  const {
    capture = [],
    add = [],
    ...series
  } = await seriesChange({ client, scope, today }, real, fields)
  const undo = await applyChanges(client, scope, {
    ...series,
    expect: [...expectOf(loaded), ...(series.expect ?? [])],
    undo: { capture: [real.id, ...capture], add },
    update_entries: [entryRow(real), ...(series.update_entries ?? [])],
  })
  return undo === null ? ok : undoable(undo)
}
