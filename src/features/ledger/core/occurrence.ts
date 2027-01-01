import {
  daysInMonth,
  diffMonths,
  lastWeekdayDay,
  nthWeekdayDay,
  weekdayIn,
  type Month,
} from './month.ts'
import type { Entry, EntryOverride } from './types.ts'

/** One occurrence landing on one day of one month. */
export type Landing = {
  entry: Entry
  /** Month the money moves in. */
  month: Month
  /** Month of the occurrence it is (in `MonthResult.counted`, `month` may be a later one: see `dueOn`). */
  competence: Month
  /** Already clamped to the month's length. */
  day: number
  amountCents: number
  /**
   * `YYYY-MM-DD` it is due, when it still waits for the bank: the balance
   * takes it at the end of today (see `core/forecast.ts`).
   */
  dueOn?: string
}

/** Whether the series rule puts an occurrence in `month` (overrides aside). */
export function occursIn(
  entry: Pick<Entry, 'recurrence' | 'repeatEvery' | 'startMonth' | 'endMonth'>,
  month: Month,
): boolean {
  const index = diffMonths(entry.startMonth, month)
  if (index < 0) return false
  const withinEnd = entry.endMonth === null || month <= entry.endMonth
  switch (entry.recurrence) {
    case 'none':
      return index === 0
    case 'yearly':
      return index % (12 * entry.repeatEvery) === 0 && withinEnd
    case 'monthly':
      return index % entry.repeatEvery === 0 && withinEnd
  }
}

function overrideFor(
  entry: Entry,
  overrides: readonly EntryOverride[],
  month: Month,
): EntryOverride | undefined {
  return overrides.find((o) => o.entryId === entry.id && o.month === month)
}

export function isSkipped(
  entry: Entry,
  overrides: readonly EntryOverride[],
  month: Month,
): boolean {
  return overrideFor(entry, overrides, month)?.skipped ?? false
}

/** Amount of the occurrence whose competence is `month` (an override wins). */
export function amountFor(entry: Entry, overrides: readonly EntryOverride[], month: Month): number {
  return overrideFor(entry, overrides, month)?.amountCents ?? entry.amountCents
}

/**
 * The series day in `month`, overrides aside: the day number, or for a
 * weekday rule the nth (or last) weekday of the start date, in `month`.
 */
export function ruleDay(entry: Entry, month: Month): number {
  return dayByRule(entry, month)
}

/** {@link ruleDay} for a rule not saved yet (the repetition dialog). */
export function dayByRule(
  rule: Pick<Entry, 'startMonth' | 'day' | 'monthBy'>,
  month: Month,
): number {
  if (rule.monthBy === 'day') return rule.day
  const anchor = Math.min(rule.day, daysInMonth(rule.startMonth))
  const weekday = weekdayIn(rule.startMonth, anchor)
  if (rule.monthBy === 'last_weekday') return lastWeekdayDay(month, weekday)
  return nthWeekdayDay(month, weekday, Math.ceil(anchor / 7))
}

/** Day of the occurrence whose competence is `month` (an override wins), unclamped. */
export function dayFor(entry: Entry, overrides: readonly EntryOverride[], month: Month): number {
  return overrideFor(entry, overrides, month)?.day ?? ruleDay(entry, month)
}

/**
 * What lands in `month` for one entry: the occurrence of `month`, if any (at
 * most one). A skipped occurrence lands nothing; days are clamped to the
 * month's length.
 */
export function landingsIn(
  entry: Entry,
  overrides: readonly EntryOverride[],
  month: Month,
): Landing[] {
  if (!occursIn(entry, month) || isSkipped(entry, overrides, month)) return []
  return [
    {
      entry,
      month,
      competence: month,
      day: Math.min(dayFor(entry, overrides, month), daysInMonth(month)),
      amountCents: amountFor(entry, overrides, month),
    },
  ]
}
