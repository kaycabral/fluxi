import { isoDate, monthRange, type Month } from './month'
import { shareName } from './name-words'
import { landingsIn, type Landing } from './occurrence'
import { addDays, landingDate, paymentFor, type OccurrencePayment } from './payments'
import type { Entry, EntryOverride } from './types'

/**
 * On a bank-fed account only the bank's transactions are real. What the user
 * planned there is a forecast: it only exists to see the balance ahead, and it
 * gives way as soon as the bank shows the real thing. Nothing is written: this
 * is worked out on every read, so a transaction the bank corrects or removes
 * brings its forecast back by itself.
 *
 * - `gone`: the bank already has it, or its date passed {@link GRACE_DAYS} ago
 *   with the bank reporting and nothing came. It counts nowhere.
 * - `waiting`: due, but the bank has not shown it yet. It stays on its own day
 *   everywhere; the balance takes it at the end of today, so a month closes
 *   with all that is planned in it. The bank's balance right now ("Saldo hoje")
 *   never has it.
 *
 * A card's bill (`repeatSource: 'bill'`) is the sync's: it takes away what the
 * bank says was paid, so here it is never matched and waits until it is settled.
 *
 * What was entered after it happened (created after its date) is a
 * record, not a forecast, and is never touched.
 */

/** Days after its date a forecast waits for the bank: weekends, holidays and the bank's own delay. */
export const GRACE_DAYS = 5
/** A bank not seen for longer than this is not reporting: nothing is due from it. */
const LIVE_DAYS = 3
/** How far from its date the real one may be when its category says it is the same (a name: the whole month too). */
const KNOWN_DAYS = 15
/** The same, when only the amount does. */
const AMOUNT_ONLY_DAYS = 3
/** Above any resemblance. */
const SAID = 100

export type BankCoverage = {
  accountId: string
  /** `YYYY-MM-DD` of the first transaction the bank reports. */
  coveredFrom: string
  /** `YYYY-MM-DD` the bank's data was last seen. */
  seenOn: string
}

/** One occurrence, by {@link forecastKey}, with the month it was due in. */
export type WaitingForecast = {
  entryId: string
  competence: Month
  month: Month
}

export type ForecastMarks = {
  /** {@link forecastKey} of what the projection leaves out. */
  gone: readonly string[]
  waiting: readonly WaitingForecast[]
}

export const NO_FORECAST_MARKS: ForecastMarks = { gone: [], waiting: [] }

export type ForecastInput = {
  coverage: readonly BankCoverage[]
  /** The user's own entries on connected accounts, with the day each was created. */
  forecasts: readonly (Entry & { createdOn: string })[]
  overrides: readonly EntryOverride[]
  payments: readonly OccurrencePayment[]
  /** The recent entries of the bank. */
  bank: readonly Entry[]
}

export function forecastKey(landing: Pick<Landing, 'entry' | 'competence'>): string {
  return `${landing.entry.id}|${landing.competence}`
}

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000
}

/** Whether both move money the same way: a transfer only between the same two accounts. */
function sameMove(plan: Landing, real: Entry): boolean {
  const { entry } = plan
  if (entry.kind === 'transfer' || real.kind === 'transfer') {
    return (
      entry.kind === real.kind &&
      entry.accountId === real.accountId &&
      entry.toAccountId === real.toAccountId
    )
  }
  return entry.kind === real.kind && plan.amountCents < 0 === real.amountCents < 0
}

/**
 * How much `real` looks like the forecast `plan`; null = it cannot be it. Its
 * account does not matter (planned on one bank, paid from another). A known
 * name bears the most different amount (an electricity bill; any amount when the
 * category agrees) and date (a bill
 * that moves within its month). An amount alone must be the very same, close by
 * and `rare`: with many R$ 50,00 around, one of them says nothing.
 */
function resemblance(plan: Landing, real: Entry, rare: boolean): number | null {
  // The user (or the sync) said it is this one.
  if (real.seriesId === plan.entry.id && real.startMonth === plan.month) return SAID
  if (!sameMove(plan, real)) return null
  const [a, b] = [Math.abs(plan.amountCents), Math.abs(real.amountCents)]
  const ratio = Math.min(a, b) / Math.max(a, b)
  const days = daysBetween(landingDate(plan), isoDate(real.startMonth, real.day))
  const name = shareName(plan.entry, real)
  const category = real.categoryId !== null && real.categoryId === plan.entry.categoryId
  const otherCategory = !category && real.categoryId !== null && plan.entry.categoryId !== null
  const near = days <= KNOWN_DAYS || real.startMonth === plan.month
  const fits =
    (name && (category || ratio >= 0.4) && near) ||
    (category && ratio >= 0.7 && days <= KNOWN_DAYS) ||
    (a === b && rare && !otherCategory && days <= AMOUNT_ONLY_DAYS)
  if (!fits) return null
  return (name ? 4 : 0) + (category ? 2 : 0) + ratio * 2 - days / 10
}

/** Each forecast with its bank entry, best resemblance first; every entry stands for one forecast only. */
function matched(plans: readonly Landing[], bank: readonly Entry[]): Set<string> {
  const seen = new Map<number, number>()
  for (const { amountCents } of bank) seen.set(amountCents, (seen.get(amountCents) ?? 0) + 1)
  const pairs = plans
    .flatMap((plan) =>
      bank.flatMap((real) => {
        const score = resemblance(plan, real, seen.get(real.amountCents) === 1)
        return score === null ? [] : [{ key: forecastKey(plan), realId: real.id, score }]
      }),
    )
    // The ids break ties, so the same data always gives the same answer.
    .sort(
      (a, b) => b.score - a.score || a.key.localeCompare(b.key) || a.realId.localeCompare(b.realId),
    )
  const plansDone = new Set<string>()
  const realsUsed = new Set<string>()
  for (const { key, realId } of pairs) {
    if (plansDone.has(key) || realsUsed.has(realId)) continue
    plansDone.add(key)
    realsUsed.add(realId)
  }
  return plansDone
}

/** One the user turned into a series is theirs, like any other. */
const isBill = (entry: Entry): boolean =>
  entry.repeatSource === 'bill' && entry.recurrence === 'none'

type Due = { landing: Landing; date: string; seenOn: string }

/** The landings of the forecasts the bank could already have, from its first day to {@link KNOWN_DAYS} ahead or the month's end. */
function dueForecasts(input: ForecastInput, today: string): Due[] {
  const coverage = new Map(input.coverage.map((c) => [c.accountId, c]))
  const until = [addDays(today, KNOWN_DAYS), `${today.slice(0, 7)}-31`].reduce((a, b) =>
    a > b ? a : b,
  )
  return input.forecasts.flatMap((entry) => {
    const accounts = [entry.accountId, entry.toAccountId]
      .filter((id) => id !== null)
      .map((id) => coverage.get(id))
    const covered = accounts.filter((c) => c !== undefined)
    // Both sides of a transfer must be the bank's: it says nothing of the other one.
    if (covered.length < accounts.length) return []
    const from = covered.map((c) => c.coveredFrom).reduce((a, b) => (a > b ? a : b))
    const seenOn = covered.map((c) => c.seenOn).reduce((a, b) => (a < b ? a : b))
    const months = monthRange(
      [from.slice(0, 7), entry.startMonth].reduce((a, b) => (a > b ? a : b)),
      until.slice(0, 7),
    )
    return months
      .flatMap((month) => landingsIn(entry, input.overrides, month))
      .map((landing) => ({ landing, date: landingDate(landing), seenOn }))
      .filter(
        ({ date }) => (isBill(entry) || date >= entry.createdOn) && date >= from && date <= until,
      )
  })
}

/** Which forecasts gave way to the bank and which still wait for it, as of `today`. */
export function forecastMarks(input: ForecastInput, today: string): ForecastMarks {
  const due = dueForecasts(input, today)
  const overdue = ({ landing, date, seenOn }: Due) =>
    !isBill(landing.entry) && addDays(date, GRACE_DAYS) < seenOn
  const open = due.filter((d) => !overdue(d))
  const found = matched(
    open.map((d) => d.landing).filter((landing) => !isBill(landing.entry)),
    input.bank,
  )
  const gone = due
    .filter((d) => overdue(d) || found.has(forecastKey(d.landing)))
    .map((d) => forecastKey(d.landing))
  const waiting = open.filter(
    ({ landing, date, seenOn }) =>
      date <= today &&
      addDays(seenOn, LIVE_DAYS) >= today &&
      !found.has(forecastKey(landing)) &&
      // Marked as paid by the user: it happened, even if the bank is late to say so.
      paymentFor(landing, input.payments) === undefined,
  )
  return {
    gone,
    waiting: waiting.map(({ landing }) => ({
      entryId: landing.entry.id,
      competence: landing.competence,
      month: landing.month,
    })),
  }
}

type Series = {
  entries: readonly Entry[]
  overrides: readonly EntryOverride[]
}

export type MonthLandings = { landings: Landing[]; counted: Landing[] }

/**
 * {@link landingsIn} for several entries of `ledger` under `marks`, without
 * what is gone. `landings` is what happens in the month, each on its own day;
 * `counted`, what moves the balance in it: the same, but with what still waits
 * for the bank (`dueOn`) moved to today. `counts` leaves entries out
 * (archived accounts).
 */
export function forecastLandings(
  ledger: Series,
  marks: ForecastMarks,
  today: string,
  counts: (entry: Entry) => boolean = () => true,
): (entries: readonly Entry[], month: Month) => MonthLandings {
  const { overrides } = ledger
  const waiting = new Set(marks.waiting.map(waitingKey))
  const gone = new Set(marks.gone)
  const moved = marks.waiting.flatMap((w) =>
    ledger.entries
      .filter((entry) => entry.id === w.entryId && counts(entry))
      .flatMap((entry) => landingsIn(entry, overrides, w.month))
      .filter((landing) => forecastKey(landing) === waitingKey(w))
      .map((landing) => ({
        ...landing,
        month: today.slice(0, 7),
        day: Number(today.slice(8, 10)),
        dueOn: landingDate(landing),
      })),
  )

  return (entries, month) => {
    const own = entries.flatMap((entry) => landingsIn(entry, overrides, month))
    if (gone.size + waiting.size === 0) return { landings: own, counted: own }
    const kept = own.filter((landing) => !gone.has(forecastKey(landing)))
    const waits = (landing: Landing) => waiting.has(forecastKey(landing))
    return {
      landings: kept.map((l) => (waits(l) ? { ...l, dueOn: landingDate(l) } : l)),
      counted: [
        ...kept.filter((landing) => !waits(landing)),
        ...moved.filter((landing) => landing.month === month),
      ],
    }
  }
}

function waitingKey(w: WaitingForecast): string {
  return `${w.entryId}|${w.competence}`
}
