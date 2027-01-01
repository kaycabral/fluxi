import { parseBRLInput } from '@cbrl/br/money'
import { centsToInput, formatMoney, monthLabel } from './format'
import type { Month } from './month'
import { isoDate } from './month'
import { amountFor, dayFor, type Landing } from './occurrence'
import { isOver, isRepeating, isSameRule } from './repeat-change'
import { entryFieldsSchema, firstIssue, type EntryFields } from './schemas'
import type { OccurrencePatch } from './scoped-edit'
import type { SeriesRef } from './series'
import { displayName } from './text-case'
import type { BudgetGroupKey, Entry, EntryKind, EntryOverride, MonthBy, Recurrence } from './types'

/**
 * The entry form's state (strings as typed) and its conversion to/from the
 * domain. Pure, so the sheet stays thin and this logic is unit-tested.
 */

export type EntryFormValues = {
  kind: EntryKind
  /** Magnitude as typed; the sign comes from `kind` and `refund` ({@link signedAmountOf}). */
  amount: string
  /**
   * Against the kind's natural direction: an expense refund ("Estorno/reembolso",
   * stored positive) or an income reversal (kept only when editing one).
   */
  refund: boolean
  description: string
  /** `YYYY-MM-DD`: its month is the start month (or the edited occurrence), its day the day. */
  date: string
  accountId: string
  toAccountId: string
  categoryId: string
  /** Budget group key; `''` = no budget group. */
  budgetGroup: BudgetGroupKey
  recurrence: Recurrence
  /** Every N months/years (custom repetition). */
  repeatEvery: number
  monthBy: MonthBy
  /** `YYYY-MM` or empty. */
  endMonth: string
  /** "Assinatura": an expense that repeats and one can cancel. */
  subscription: boolean
  tags: string[]
}

/** What the sheet is editing: an entry, optionally one occurrence of it (`month`). */
export type EditTarget = {
  entry: Entry
  overrides: readonly EntryOverride[]
  month: Month | null
  /** The occurrence opened from a list (its "Pago" lives in the form). */
  landing?: Landing
  /** `YYYY-MM-DD` that occurrence was marked paid/received; null = not yet. */
  paidOn?: string | null
}

/** Natural direction of a kind: income enters (+), expenses and transfers leave (−). */
const naturalSign = (kind: EntryKind): 1 | -1 => (kind === 'income' ? 1 : -1)

/** Whether a signed amount goes against its kind (expense refund, income reversal). */
export function isReversed(kind: EntryKind, amountCents: number): boolean {
  return Math.sign(amountCents) === -naturalSign(kind)
}

/**
 * The signed amount for a typed magnitude: the kind's direction, flipped by
 * `refund` (never for a transfer, which always leaves its source account).
 */
export function signedAmountOf(kind: EntryKind, refund: boolean, magnitude: number): number {
  const sign = refund && kind !== 'transfer' ? -naturalSign(kind) : naturalSign(kind)
  return magnitude === 0 ? 0 : sign * magnitude
}

/** A new entry; an expense starts without a budget group until a category suggests one. */
export function newEntryValues(input: {
  date: string
  accountId: string
  kind?: EntryKind
}): EntryFormValues {
  return {
    kind: input.kind ?? 'expense',
    amount: '',
    refund: false,
    description: '',
    date: input.date,
    accountId: input.accountId,
    toAccountId: '',
    categoryId: '',
    budgetGroup: '',
    recurrence: 'none',
    repeatEvery: 1,
    monthBy: 'day',
    endMonth: '',
    subscription: false,
    tags: [],
  }
}

/**
 * Whether the sheet edits one occurrence of a series (amount/day changes then
 * ask for a scope).
 */
export function isOccurrenceEdit(target: EditTarget | null): boolean {
  return target !== null && target.month !== null && target.entry.recurrence !== 'none'
}

/** Month of the occurrence a delete applies to (asks for a scope); null deletes the entry. */
export function deleteMonthOf(target: EditTarget | null): Month | null {
  if (target === null || target.entry.recurrence === 'none') return null
  return target.month
}

/** A one-off, as the repetition switch leaves it. */
export const NO_REPEAT = {
  recurrence: 'none',
  repeatEvery: 1,
  monthBy: 'day',
  endMonth: '',
} as const satisfies Partial<EntryFormValues>

/** The series an entry is or (the bank's) belongs to, when it already ended: its switch is off. */
export function endedSeriesOf(
  entry: Entry,
  series: SeriesRef | null,
  today: string,
): SeriesRef | null {
  const own = isRepeating(entry) ? { ...entry, subscription: entry.subscription === true } : series
  return own !== null && isOver(own, today) ? own : null
}

/** Whether the form gives the entry another repetition: it is then a change of its own, with no scope to ask. */
export function isNewRepetition(target: EditTarget, values: EntryFormValues, today: string) {
  const ended = endedSeriesOf(target.entry, null, today) !== null
  return !isSameRule(ended ? NO_REPEAT : target.entry, values)
}

/** `series` = the one a bank transaction belongs to: its switches show it. */
export function editEntryValues(
  target: EditTarget,
  { series, today }: { series: SeriesRef | null; today: string },
): EntryFormValues {
  const { entry } = target
  const rule = series ?? entry
  const occurrence = isOccurrenceEdit(target) ? target.month : null
  const month = occurrence ?? entry.startMonth
  const amountCents =
    occurrence === null ? entry.amountCents : amountFor(entry, target.overrides, occurrence)
  const day = occurrence === null ? entry.day : dayFor(entry, target.overrides, occurrence)
  return {
    kind: entry.kind,
    amount: centsToInput(Math.abs(amountCents)),
    refund: isReversed(entry.kind, amountCents),
    description: entry.description,
    date: isoDate(month, day),
    accountId: entry.accountId,
    toAccountId: entry.toAccountId ?? '',
    categoryId: entry.categoryId ?? '',
    budgetGroup: entry.budgetGroup ?? '',
    recurrence: rule.recurrence,
    repeatEvery: rule.repeatEvery,
    monthBy: rule.monthBy,
    endMonth: rule.endMonth ?? '',
    subscription: rule.subscription ?? false,
    tags: [...entry.tags],
    ...(endedSeriesOf(entry, series, today) === null ? {} : { ...NO_REPEAT, subscription: false }),
  }
}

export type FieldsResult = { ok: true; fields: EntryFields } | { ok: false; error: string }

/** Form values → validated domain fields. */
export function valuesToFields(values: EntryFormValues): FieldsResult {
  const magnitude = parseBRLInput(values.amount)
  if (magnitude === null) return { ok: false, error: 'Informe o valor.' }
  const amountCents = signedAmountOf(values.kind, values.refund, magnitude)
  const date = /^(\d{4}-\d{2})-(\d{2})$/.exec(values.date)
  if (date === null) return { ok: false, error: 'Informe a data.' }
  const transfer = values.kind === 'transfer'
  const repeats = values.recurrence !== 'none'
  const candidate = {
    kind: values.kind,
    description: values.description,
    amountCents,
    accountId: values.accountId,
    toAccountId: transfer ? values.toAccountId || null : null,
    categoryId: transfer ? null : values.categoryId || null,
    budgetGroup: values.kind === 'expense' ? values.budgetGroup || null : null,
    tags: values.tags,
    startMonth: date[1] ?? '',
    day: Number(date[2]),
    recurrence: values.recurrence,
    repeatEvery: repeats ? values.repeatEvery : 1,
    monthBy: values.recurrence === 'monthly' ? values.monthBy : 'day',
    endMonth: repeats ? values.endMonth || null : null,
    subscription: values.subscription && repeats && values.kind === 'expense',
  }
  if (values.accountId === '') return { ok: false, error: 'Escolha a conta.' }
  const parsed = entryFieldsSchema.safeParse(candidate)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  return { ok: true, fields: parsed.data }
}

/** Amount/day change on the edited occurrence (empty when none changed). */
export function occurrencePatchOf(target: EditTarget, fields: EntryFields): OccurrencePatch {
  if (!isOccurrenceEdit(target) || target.month === null) return {}
  const patch: OccurrencePatch = {}
  if (fields.amountCents !== amountFor(target.entry, target.overrides, target.month)) {
    patch.amountCents = fields.amountCents
  }
  if (fields.day !== dayFor(target.entry, target.overrides, target.month)) {
    patch.day = fields.day
  }
  return patch
}

export function isEmptyPatch(patch: OccurrencePatch): boolean {
  return patch.amountCents === undefined && patch.day === undefined
}

/** "Luz em dez/26: valor R$ 260 → R$ 300, dia 15 → 20" for the scope dialog. */
export function describeOccurrenceChange(
  target: EditTarget,
  month: Month,
  patch: OccurrencePatch,
): string {
  const changes: string[] = []
  if (patch.amountCents !== undefined) {
    const before = amountFor(target.entry, target.overrides, month)
    // Magnitudes, unless the direction changes too (an expense turned refund).
    const show =
      Math.sign(before) === Math.sign(patch.amountCents) ? Math.abs : (cents: number) => cents
    changes.push(`valor ${formatMoney(show(before))} → ${formatMoney(show(patch.amountCents))}`)
  }
  if (patch.day !== undefined)
    changes.push(`dia ${dayFor(target.entry, target.overrides, month)} → ${patch.day}`)
  return `${displayName(target.entry.description)} em ${monthLabel(month)}: ${changes.join(', ')}`
}
