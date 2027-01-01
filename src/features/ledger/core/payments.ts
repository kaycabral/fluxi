import { addMonths, isoDate, monthRange, type Month } from './month'
import { isSkipped, landingsIn, occursIn, type Landing } from './occurrence'
import type { Entry, EntryOverride } from './types'

/**
 * "Pago/recebido" status of occurrences. A payment is keyed like an override:
 * the entry and the occurrence's competence month. It is only a status: the
 * projection already counts every occurrence, paid or not.
 *
 * "Today" is always passed in (`YYYY-MM-DD` in the user's local date; the
 * server computes it in the viewer's time zone), so nothing here reads the clock.
 */

export type OccurrencePayment = {
  entryId: string
  /** Competence month of the occurrence. */
  month: Month
  /** `YYYY-MM-DD`. */
  paidOn: string
}

/** What identifies one payable occurrence. */
export type PaymentKey = Pick<OccurrencePayment, 'entryId' | 'month'>

export type PaymentStatus = 'paid' | 'overdue' | 'upcoming'

export function paymentKeyOf(landing: Landing): PaymentKey {
  return { entryId: landing.entry.id, month: landing.competence }
}

export function samePaymentKey(a: PaymentKey, b: PaymentKey): boolean {
  return a.entryId === b.entryId && a.month === b.month
}

/** The payment of the occurrence a landing is, if any. */
export function paymentFor(
  landing: Landing,
  payments: readonly OccurrencePayment[],
): OccurrencePayment | undefined {
  const key = paymentKeyOf(landing)
  return payments.find((p) => samePaymentKey(p, key))
}

/** `YYYY-MM-DD` the money moves (the landing's month and clamped day). */
export function landingDate(landing: Landing): string {
  return isoDate(landing.month, landing.day)
}

/**
 * Whether it is the bank that says this happened, so there is nothing for the
 * user to mark: its own transactions, and what is planned on a connected
 * account (`connected`), which gives way when the real one arrives. What is
 * already past there stays in the user's hands: a record of theirs, or a bank
 * that stopped reporting.
 */
export function bankSettles(
  landing: Landing,
  connected: readonly string[],
  today: string,
): boolean {
  const { entry } = landing
  if (entry.fromBank || landing.dueOn !== undefined) return true
  return onConnected(entry, connected) && landingDate(landing) >= today
}

/** Whether the bank reports every account the entry touches. */
export function onConnected(
  entry: Pick<Entry, 'accountId'> & { toAccountId: string | null },
  connected: readonly string[],
): boolean {
  return [entry.accountId, entry.toAccountId]
    .filter((id) => id !== null)
    .every((id) => connected.includes(id))
}

/**
 * The payments that say something happened. On a connected account only the
 * bank says so, and never ahead of time: what is still to come there is not
 * paid, whatever was marked before (an old mark the screen no longer lets the
 * user take back, a card installment the bank already lists).
 */
export function settledPayments<P extends OccurrencePayment>(
  ledger: { entries: readonly Entry[]; overrides: readonly EntryOverride[]; payments: P[] },
  connected: readonly string[],
  today: string,
): P[] {
  const ahead = ledger.payments.filter((p) => p.month >= today.slice(0, 7))
  if (ahead.length === 0) return ledger.payments
  const entries = new Map(ledger.entries.map((e) => [e.id, e]))
  const early = new Set(
    ahead.filter((p) => {
      const entry = entries.get(p.entryId)
      if (entry === undefined || !(entry.fromBank || onConnected(entry, connected))) return false
      return landingsIn(entry, ledger.overrides, p.month).some((l) => landingDate(l) > today)
    }),
  )
  return ledger.payments.filter((p) => !early.has(p))
}

/** What a new entry marked as paid has already paid: every occurrence up to `today`. */
export function landedBy(entry: Entry, today: string): Landing[] {
  if (isoDate(entry.startMonth, entry.day) > today) return []
  return monthRange(entry.startMonth, today.slice(0, 7))
    .flatMap((month) => landingsIn(entry, [], month))
    .filter((landing) => landingDate(landing) <= today)
}

/** Paid when there is a payment; otherwise overdue before `today` (unless the bank may still show it), else upcoming. */
export function paymentStatus(
  landing: Landing,
  payments: readonly OccurrencePayment[],
  today: string,
): PaymentStatus {
  if (paymentFor(landing, payments) !== undefined) return 'paid'
  return landing.dueOn === undefined && landingDate(landing) < today ? 'overdue' : 'upcoming'
}

/** `YYYY-MM-DD` plus `days` (calendar arithmetic in UTC, so no DST surprises). */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number)
  const next = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days))
  return next.toISOString().slice(0, 10)
}

export const PAYABLE_GROUP_KEYS = ['overdue', 'next7', 'restOfMonth', 'nextMonth', 'paid'] as const
export type PayableGroupKey = (typeof PAYABLE_GROUP_KEYS)[number]

export const PAYABLE_GROUP_LABELS: Record<PayableGroupKey, string> = {
  overdue: 'Atrasadas',
  next7: 'Próximos 7 dias',
  restOfMonth: 'Resto do mês',
  nextMonth: 'Próximo mês',
  paid: 'Pagos neste mês',
}

export type PayableItem = {
  landing: Landing
  date: string
  status: PaymentStatus
  payment: OccurrencePayment | null
}

export type PayableGroup = {
  key: PayableGroupKey
  label: string
  items: PayableItem[]
  /** Totals of the group by kind (always positive cents). */
  incomeCents: number
  expenseCents: number
  transferCents: number
}

/** What still waits for the bank is never late: it counts as due today. */
function aheadDate(landing: Landing, today: string): string {
  const date = landingDate(landing)
  return landing.dueOn !== undefined && date < today ? today : date
}

/** Unpaid landings go to the first group whose window holds their date. */
function unpaidGroupOf(date: string, today: string): PayableGroupKey | null {
  const month = today.slice(0, 7)
  if (date < today) return 'overdue'
  if (date <= addDays(today, 6)) return 'next7'
  if (date.slice(0, 7) === month) return 'restOfMonth'
  if (date.slice(0, 7) === addMonths(month, 1)) return 'nextMonth'
  return null
}

function paidGroupOf(
  date: string,
  today: string,
  options: { includePaid?: boolean },
): PayableGroupKey | null {
  return options.includePaid === true && date.slice(0, 7) === today.slice(0, 7) ? 'paid' : null
}

/**
 * "A pagar": the unpaid occurrences of `landings` grouped as Atrasadas (before
 * `today`), Próximos 7 dias (today + 6), Resto do mês and Próximo mês, each in
 * date order with totals per kind. With `includePaid`, a last group lists the
 * paid occurrences that land in the current month. Empty groups are dropped.
 * The caller decides how far back "Atrasadas" looks by the landings it passes.
 */
export function groupPayables(
  landings: readonly Landing[],
  payments: readonly OccurrencePayment[],
  today: string,
  options: { includePaid?: boolean } = {},
): PayableGroup[] {
  const buckets = new Map<PayableGroupKey, PayableItem[]>()
  for (const landing of landings) {
    const date = landingDate(landing)
    const payment = paymentFor(landing, payments) ?? null
    const key =
      payment === null
        ? unpaidGroupOf(aheadDate(landing, today), today)
        : paidGroupOf(date, today, options)
    if (key === null) continue
    const status = paymentStatus(landing, payments, today)
    const items = buckets.get(key) ?? []
    items.push({ landing, date, status, payment })
    buckets.set(key, items)
  }
  return PAYABLE_GROUP_KEYS.flatMap((key) => {
    const items = buckets.get(key)
    if (items === undefined) return []
    items.sort((a, b) => a.date.localeCompare(b.date))
    // Income is signed positive, expenses and transfers negative: totals are magnitudes.
    const total = (kind: Entry['kind']) =>
      (kind === 'income' ? 1 : -1) *
      items
        .filter((i) => i.landing.entry.kind === kind)
        .reduce((sum, i) => sum + i.landing.amountCents, 0)
    return [
      {
        key,
        label: PAYABLE_GROUP_LABELS[key],
        items,
        incomeCents: total('income'),
        expenseCents: total('expense'),
        transferCents: total('transfer'),
      },
    ]
  })
}

/** How many months back "A pagar" looks for overdue occurrences. */
export const PAYABLES_LOOKBACK_MONTHS = 12

/**
 * Months "A pagar" loads: a fixed {@link PAYABLES_LOOKBACK_MONTHS} back to the
 * next month. Older unpaid occurrences are history, never "Atrasadas".
 */
export function payablesWindow(today: Month): { from: Month; to: Month } {
  return { from: addMonths(today, -PAYABLES_LOOKBACK_MONTHS), to: addMonths(today, 1) }
}

/** Payments that no longer match an occurrence of the (edited) series: a month it no longer occurs in or skips. */
export function stalePayments<P extends OccurrencePayment>(
  entry: Entry,
  overrides: readonly EntryOverride[],
  payments: readonly P[],
): P[] {
  return payments.filter(
    (p) =>
      p.entryId === entry.id && (!occursIn(entry, p.month) || isSkipped(entry, overrides, p.month)),
  )
}

/**
 * Where the payments of a series go when a `future` edit splits it at
 * `month`: those from `month` on move to the new entry, earlier ones stay.
 */
export function splitPayments<P extends OccurrencePayment>(
  payments: readonly P[],
  split: { fromEntryId: string; toEntryId: string; month: Month },
): P[] {
  return payments.map((p) =>
    p.entryId !== split.fromEntryId || p.month < split.month
      ? p
      : { ...p, entryId: split.toEntryId },
  )
}

/** Rows per page of the dashboard's "Contas": it pages with arrows, never scrolls inside the page. */
export const BILLS_PREVIEW = 6

/** The count box of each "Contas" tab: room for 3 digits, so loading and data line up. */
export const BILLS_COUNT_CLASS = 'inline-block min-w-[3ch] text-center tabular-nums'

/** The "Contas" tabs line: slides sideways when the card is narrower than the four tabs. */
export const BILLS_TABS_CLASS = 'max-w-full justify-start overflow-x-auto [scrollbar-width:none]'
