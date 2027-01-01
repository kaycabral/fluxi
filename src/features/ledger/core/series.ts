import { addMonths, monthRange, type Month } from './month'
import type { SeriesRule } from './repeat-change'
import type { Entry, EntryOverride } from './types'

/** What every screen needs to know of a recurring entry to mark the transactions that are its occurrences. */
export type SeriesRef = SeriesRule & { subscription: boolean }

/** The space's monthly and yearly entries, by id. */
export type SeriesRefs = Readonly<Partial<Record<string, SeriesRef>>>

/** The series a bank transaction is an occurrence of; null = none, or one the user deleted. */
export function seriesOf(entry: Pick<Entry, 'seriesId'>, series: SeriesRefs): SeriesRef | null {
  return entry.seriesId == null ? null : (series[entry.seriesId] ?? null)
}

/** How an entry repeats: a planned one by its own rule, the bank's by the series it belongs to. */
export function repetitionOf(entry: Entry, series: SeriesRefs): SeriesRef | null {
  return entry.recurrence === 'none'
    ? seriesOf(entry, series)
    : { ...entry, subscription: entry.subscription === true }
}

/** How an entry shows it repeats. */
export function repeatMarkOf(entry: Entry, series: SeriesRefs): 'subscription' | 'repeats' | null {
  const of = repetitionOf(entry, series)
  if (of === null) return null
  return of.subscription ? 'subscription' : 'repeats'
}

/** Whether a series ends without ever having had an occurrence: nothing of it is left to keep. */
export function isHollow(
  entry: Pick<Entry, 'startMonth' | 'endMonth'>,
  overrides: readonly EntryOverride[],
): boolean {
  if (entry.endMonth === null) return false
  const deleted = new Set(overrides.filter((o) => o.deleted).map((o) => o.month))
  return monthRange(entry.startMonth, entry.endMonth).every((month) => deleted.has(month))
}

/** The months a series gains by starting on `from`; none when it already did. */
export function monthsBefore(entry: Pick<Entry, 'startMonth'>, from: Month): Month[] {
  return from < entry.startMonth ? monthRange(from, addMonths(entry.startMonth, -1)) : []
}
