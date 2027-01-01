import { addMonths, diffMonths, type Month } from './month'
import { occursIn } from './occurrence'
import type { Entry, EntryKind, EntryOverride } from './types'

export type EditScope = 'one' | 'future' | 'all'

export type OccurrencePatch = {
  amountCents?: number
  day?: number
}

export type ScopedEdit = {
  /** Occurrence (competence month) the edit was made on. */
  month: Month
  patch: OccurrencePatch
  scope: EditScope
}

export type SeriesState = {
  entry: Entry
  overrides: readonly EntryOverride[]
}

export type ScopedEditResult = {
  /** The edited entry first; a second entry when `future` split the series. */
  entries: Entry[]
  /** Complete override set of every entry in `entries`. */
  overrides: EntryOverride[]
}

/**
 * A signed amount re-signed for a kind change: a transfer always leaves its
 * source (negative); otherwise the sign flips only when the kind's natural
 * direction does (income ↔ expense), so a refund stays a refund.
 */
export function resignAmount(from: EntryKind, to: EntryKind, amountCents: number): number {
  if (to === 'transfer') return -Math.abs(amountCents)
  return (from === 'income') === (to === 'income') ? amountCents : -amountCents
}

/** The series re-signed for `kind` (amount and override amounts); the same state when nothing changes. */
export function resignForKind(state: SeriesState, kind: EntryKind): SeriesState {
  const { entry } = state
  const resign = (cents: number) => resignAmount(entry.kind, kind, cents)
  const changed =
    resign(entry.amountCents) !== entry.amountCents ||
    state.overrides.some((o) => o.amountCents !== null && resign(o.amountCents) !== o.amountCents)
  if (!changed) return state
  return {
    entry: { ...entry, amountCents: resign(entry.amountCents) },
    overrides: state.overrides.map((o) =>
      o.amountCents === null ? o : { ...o, amountCents: resign(o.amountCents) },
    ),
  }
}

const isEmptyOverride = (o: EntryOverride) => o.amountCents === null && o.day === null && !o.skipped

/** Apply a per-occurrence patch to every occurrence of `entry`. */
function patchEntry(entry: Entry, patch: OccurrencePatch): Entry {
  const { day, amountCents = entry.amountCents } = patch
  // A new day for the whole series pins it to that day number (no weekday rule).
  const dayRule = day === undefined ? {} : { day, monthBy: 'day' as const }
  return { ...entry, amountCents, ...dayRule }
}

function editOne(state: SeriesState, month: Month, patch: OccurrencePatch): ScopedEditResult {
  const { entry } = state
  const own = state.overrides.filter((o) => o.entryId === entry.id)
  const current = own.find((o) => o.month === month) ?? {
    entryId: entry.id,
    month,
    amountCents: null,
    day: null,
    skipped: false,
    deleted: false,
  }
  const next: EntryOverride = {
    ...current,
    amountCents: patch.amountCents ?? current.amountCents,
    day: patch.day ?? current.day,
  }
  return {
    entries: [entry],
    overrides: [...own.filter((o) => o.month !== month), next],
  }
}

/** `overrides` without the fields `patch` sets (dropping the ones left empty): the patch wins over them. */
function clearPatched(
  overrides: readonly EntryOverride[],
  patch: OccurrencePatch,
): EntryOverride[] {
  return overrides
    .map((o) => ({
      ...o,
      amountCents: patch.amountCents === undefined ? o.amountCents : null,
      day: patch.day === undefined ? o.day : null,
    }))
    .filter((o) => !isEmptyOverride(o))
}

function editAll(state: SeriesState, patch: OccurrencePatch): ScopedEditResult {
  const { entry } = state
  const overrides = clearPatched(
    state.overrides.filter((o) => o.entryId === entry.id),
    patch,
  )
  return { entries: [patchEntry(entry, patch)], overrides }
}

/**
 * The series after its occurrence of `from` is moved to the month `to` (the
 * date's month in the sheet): the start moves by as many months, the end
 * stays. Opening the first occurrence and picking the month before makes the
 * repetition start a month earlier.
 */
export function shiftStart(entry: Entry, from: Month, to: Month): Entry {
  return { ...entry, startMonth: addMonths(entry.startMonth, diffMonths(from, to)) }
}

/** The series cut to end right before `month` (a later occurrence). */
export function endSeriesBefore(entry: Entry, month: Month): Entry {
  return { ...entry, endMonth: addMonths(month, -1) }
}

function editFuture(
  state: SeriesState,
  month: Month,
  patch: OccurrencePatch,
  newId: () => string,
): ScopedEditResult {
  const { entry } = state
  const own = state.overrides.filter((o) => o.entryId === entry.id)
  if (month === entry.startMonth) {
    return {
      entries: [patchEntry(entry, patch)],
      overrides: clearPatched(own, patch),
    }
  }

  const before = endSeriesBefore(entry, month)
  const after = patchEntry({ ...entry, id: newId(), startMonth: month }, patch)

  return {
    entries: [before, after],
    overrides: [
      ...own.filter((o) => o.month < month),
      ...clearPatched(
        own.filter((o) => o.month >= month),
        patch,
      ).map((o) => ({ ...o, entryId: after.id })),
    ],
  }
}

/**
 * Apply an amount/day change made on the occurrence of `month`:
 * - `one`: a per-month override (merged into an existing one);
 * - `future`: from `month` on. At the series start it edits the entry;
 *   otherwise it SPLITS the series: the original ends at `month - 1` and
 *   a new entry starts at `month` with the patch and the overrides from
 *   `month` on;
 * - `all`: edits the entry and clears the patched fields from every override
 *   (dropping overrides left empty).
 *
 * `month` must be an occurrence of the entry. `newId` mints ids for the split.
 */
export function applyScopedEdit(
  state: SeriesState,
  edit: ScopedEdit,
  newId: () => string,
): ScopedEditResult {
  const { month, patch, scope } = edit
  if (!occursIn(state.entry, month)) {
    throw new RangeError(`entry ${state.entry.id} has no occurrence in ${month}`)
  }
  switch (scope) {
    case 'one':
      return editOne(state, month, patch)
    case 'all':
      return editAll(state, patch)
    case 'future':
      return editFuture(state, month, patch, newId)
  }
}
