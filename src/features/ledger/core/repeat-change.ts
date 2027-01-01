import { GRACE_DAYS } from './forecast'
import { addMonths, isoDate, monthRange, type Month } from './month'
import { dayByRule, landingsIn, occursIn } from './occurrence'
import { addDays, landingDate } from './payments'
import type { Entry, EntryOverride } from './types'

/**
 * Turning a repetition on, off or into another. What already happened is
 * history and stays; only the occurrences still ahead come and go.
 */

/** When a series lands. */
export type SeriesRule = Pick<
  Entry,
  'recurrence' | 'repeatEvery' | 'monthBy' | 'startMonth' | 'day' | 'endMonth'
>

/** The rule itself, whenever it starts or ends. */
type Rule = Pick<Entry, 'recurrence' | 'repeatEvery' | 'monthBy'>

export const isRepeating = ({ recurrence }: Pick<Entry, 'recurrence'>): boolean =>
  recurrence !== 'none'

export const isSameRule = (a: Rule, b: Rule): boolean =>
  a.recurrence === b.recurrence && a.repeatEvery === b.repeatEvery && a.monthBy === b.monthBy

const dateIn = (rule: SeriesRule, month: Month) => isoDate(month, dayByRule(rule, month))

/** Whether a series ended: nothing of it is ahead of `today`. */
export function isOver(rule: SeriesRule, today: string): boolean {
  return rule.endMonth !== null && dateIn(rule, rule.endMonth) <= today
}

/** `YYYY-MM-DD` of the first occurrence after `day`; null = it ends before one. */
export function nextAfter(rule: SeriesRule, day: string): string | null {
  const from = [rule.startMonth, day.slice(0, 7)].reduce((a, b) => (a > b ? a : b))
  const step = rule.recurrence === 'yearly' ? 12 * rule.repeatEvery : rule.repeatEvery
  const month = monthRange(from, addMonths(from, 2 * step)).find(
    (m) => occursIn(rule, m) && dateIn(rule, m) > day,
  )
  return month === undefined ? null : dateIn(rule, month)
}

/** The occurrences after `month` whose date already passed: turning the repetition on says nothing of them. */
export function goneByAfter(rule: SeriesRule, month: Month, today: string): Month[] {
  return monthRange(month, today.slice(0, 7)).filter(
    (m) => m > month && occursIn(rule, m) && dateIn(rule, m) <= today,
  )
}

/** Those months out of the series for good. */
export function withoutMonths(entryId: string, months: readonly Month[]): EntryOverride[] {
  return months.map((month) => ({
    entryId,
    month,
    amountCents: null,
    day: null,
    skipped: true,
    deleted: true,
  }))
}

/** What tells which occurrences of a series happened. */
export type Settled = {
  today: string
  /** The bank reports its account: only what it (or the user) confirmed happened. */
  connected: boolean
  /** `YYYY-MM-DD` of the bank's transactions that are its occurrences. */
  charges: readonly string[]
  /** Months the user marked as paid. */
  paid: readonly Month[]
}

/** The occurrence a charge is: the nearest one, as a bill due on the 31st may be charged on the 1st. */
function occurrenceOf(rule: SeriesRule, charge: string): Month {
  const month = charge.slice(0, 7)
  const apart = (m: Month) => Math.abs(Date.parse(dateIn(rule, m)) - Date.parse(charge))
  return [month, addMonths(month, -1), addMonths(month, 1)]
    .filter((m) => occursIn({ ...rule, endMonth: null }, m))
    .reduce((best, m) => (apart(m) < apart(best) ? m : best), month)
}

/** The last occurrence that happened; null = none did, it was all ahead. */
export function lastSettled(
  entry: Entry,
  overrides: readonly EntryOverride[],
  { today, connected, charges, paid }: Settled,
): Month | null {
  const told = [...charges.map((charge) => occurrenceOf(entry, charge)), ...paid]
  const until = connected ? addDays(today, -GRACE_DAYS - 1) : today
  const landed =
    connected && charges.length > 0
      ? []
      : monthRange(entry.startMonth, today.slice(0, 7))
          .flatMap((month) => landingsIn(entry, overrides, month))
          .filter((landing) => landingDate(landing) <= until)
          .map((landing) => landing.competence)
  return [...told, ...landed].sort().at(-1) ?? null
}
