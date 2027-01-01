import { counterpartyOf } from './counterparty'
import type { Month } from './month'
import { shareName } from './name-words'
import type { SeriesRule } from './repeat-change'
import { type Entry } from './types'

/** How a series repeats and until when, as the form says. */
export type RuleFields = Pick<SeriesRule, 'recurrence' | 'repeatEvery' | 'monthBy' | 'endMonth'>

/**
 * "Repete" on a bank transaction: the series that starts on it. The
 * transaction itself stays as it is and is the first occurrence, so the
 * forecasts begin on the first date still ahead of `today`; each one gives way
 * when its own transaction arrives (`forecast.ts`). That is told by name, so a
 * bare "Pix" takes the other side's.
 */
export function seriesFrom(real: Entry, rule: RuleFields): Omit<Entry, 'id'> {
  const party = counterpartyOf(real)
  const nameless = party !== null && !shareName(real, null)
  return {
    ...real,
    ...rule,
    description: nameless ? party : real.description,
    fromBank: false,
    merchantName: null,
    counterpartyName: null,
    counterpartyDocument: null,
    occurredAt: null,
    bankOrder: null,
    bankDescription: null,
    repeatSource: 'marked',
    seriesId: null,
  }
}

/** Under half (or over double) the amount it is another bill of the same company. */
const SIMILAR_AMOUNT = 0.5

/** The forecast of the same rule among `entries` that already stands for `real`: same direction, a name in common, a similar amount. */
export function forecastOf(
  real: Entry & RuleFields,
  entries: readonly Entry[],
  from: Month,
): Entry | null {
  return (
    entries.find(
      (e) =>
        !e.fromBank &&
        e.recurrence === real.recurrence &&
        e.repeatEvery === real.repeatEvery &&
        (e.endMonth === null || e.endMonth >= from) &&
        e.kind === real.kind &&
        e.amountCents < 0 === real.amountCents < 0 &&
        Math.min(e.amountCents / real.amountCents, real.amountCents / e.amountCents) >=
          SIMILAR_AMOUNT &&
        shareName(e, real),
    ) ?? null
  )
}
