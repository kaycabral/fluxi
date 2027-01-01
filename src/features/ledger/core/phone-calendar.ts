import {
  balanceKnownFrom,
  dayCells,
  monthWeeks,
  WEEKDAY_SHORT,
  weekdayOf,
  type CalendarViewMode,
  type DayCell,
} from './calendar-views'
import { dayLongLabel } from './format'
import { firstFoldedDay, loadedFrom } from './history'
import { addMonths, monthRange, type Month } from './month'
import type { Landing } from './occurrence'
import { ledgerSpan, OPEN_SERIES_HORIZON_MONTHS } from './search'
import type { Entry } from './types'
import type { LedgerData, Timeline } from './view'

/**
 * The phone calendar, laid out like Apple's: years, then months in one endless
 * scroll, then days in a pager. Pure geometry and lookups; the gestures live in
 * `ui/calendar/phone`.
 */

/** How a month shows what its days hold; `list` adds the chosen day's list below. */
export const MONTH_LAYOUTS = ['list', 'compact', 'stacked', 'details'] as const
export type MonthLayout = (typeof MONTH_LAYOUTS)[number]

export const MONTH_LAYOUT_LABELS: Record<MonthLayout, string> = {
  compact: 'Compacto',
  stacked: 'Empilhado',
  details: 'Detalhes',
  list: 'Lista',
}

/** Height of a week in each layout (px). */
export const WEEK_PX: Record<MonthLayout, number> = {
  list: 54,
  compact: 72,
  stacked: 90,
  details: 116,
}

/** Room for the month's name over its first week (px). */
export const MONTH_NAME_PX = 34

/** Where the phone is: Apple's three levels. Every day view (day, week, 4 days, list) is the last. */
export type PhoneLevel = 'year' | 'month' | 'day'

export function phoneLevel(view: CalendarViewMode): PhoneLevel {
  if (view === 'year' || view === 'month') return view
  return 'day'
}

/** The ways to see days on a phone; a week is the strip over any of them. */
export const PHONE_DAY_VIEWS = [
  'day',
  'four_days',
  'schedule',
] as const satisfies CalendarViewMode[]
export type PhoneDayView = (typeof PHONE_DAY_VIEWS)[number]

export function phoneDayView(view: CalendarViewMode): PhoneDayView | undefined {
  return PHONE_DAY_VIEWS.find((option) => option === view)
}

/**
 * What the round button of today does, as Apple's: brings today back when it is
 * not on screen; there already, goes one level in, down to the day.
 * `date` is what the screen shows; `picks` = its month has a chosen day.
 */
export function todayStep(
  level: PhoneLevel,
  date: string,
  today: string,
  picks: boolean,
): PhoneLevel | 'back' {
  if (level === 'year') return date.slice(0, 4) === today.slice(0, 4) ? 'month' : 'back'
  if (level === 'day') return 'back'
  const here = picks ? date === today : date.slice(0, 7) === today.slice(0, 7)
  return here ? 'day' : 'back'
}

/** Years the phone scrolls through on each side of today (more when the ledger or the URL go further). */
const YEARS_AROUND = 5

export function phoneYears(dates: readonly string[], today: string): { from: number; to: number } {
  const year = Number(today.slice(0, 4))
  const years = dates.map((date) => Number(date.slice(0, 4)))
  return {
    from: Math.min(year - YEARS_AROUND, ...years),
    to: Math.max(year + YEARS_AROUND, ...years),
  }
}

export type MonthRuler = {
  months: readonly Month[]
  /** Total height (px). */
  height: number
  /** Where the first week of `month` starts (px). */
  topOf: (month: Month) => number
  /** The month at the top of a scroller at `y`: the one with most of a week still showing there. */
  at: (y: number) => Month
}

/** Positions of every month of the years `from`–`to` in one scroll, with weeks of `weekPx`. */
export function monthRuler(from: number, to: number, weekPx: number): MonthRuler {
  const tops = new Map<Month, number>()
  const first: Month = `${from}-01`
  let height = 0
  for (let month = first; month <= `${to}-12`; month = addMonths(month, 1)) {
    tops.set(month, height + MONTH_NAME_PX)
    height += MONTH_NAME_PX + monthWeeks(month).length * weekPx
  }
  const months = [...tops.keys()]
  const topOf = (month: Month) => tops.get(month) ?? 0
  return {
    months,
    height,
    topOf,
    at: (scrolled) => months.findLast((month) => topOf(month) - weekPx / 2 <= scrolled) ?? first,
  }
}

/** Days from `from` to `to` (`YYYY-MM-DD`), negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** The day a month opens on: today in its own month, else the 1st. */
export function dayToOpen(month: Month, today: string): string {
  return today.startsWith(month) ? today : `${month}-01`
}

/** An amount that fits a seventh of a phone: whole reais, then thousands ("1.850", "12 mil", "1,2 mi"). */
export function shortAmount(cents: number): string {
  const reais = Math.round(Math.abs(cents) / 100)
  if (reais >= 1_000_000) {
    return `${(reais / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  }
  if (reais >= 10_000) return `${Math.round(reais / 1000).toLocaleString('pt-BR')} mil`
  return reais.toLocaleString('pt-BR', { useGrouping: true })
}

/** Heading of a day that fits beside its balance: `Sexta, 1 de jan.`, with the year when it is not today's. */
export function shortDayHeading(date: string, today: string): string {
  const label = dayLongLabel(date)
    .replace('-feira', '')
    .replace(/ de (\S{3})\S*$/, ' de $1.')
    .replace(/^./, (letter) => letter.toLocaleUpperCase('pt-BR'))
  return date.slice(0, 4) === today.slice(0, 4) ? label : `${label} de ${date.slice(0, 4)}`
}

/** Heading of a day in a column of its own, under the month and the year: `Qui, 21`. */
export function columnDayHeading(date: string): string {
  return `${WEEKDAY_SHORT[weekdayOf(date)]?.replace('.', '')}, ${Number(date.slice(8, 10))}`
}

/** What came in and went out among `landings` (transfers only move money around). */
export function dayTotals(landings: readonly Landing[]): { inCents: number; outCents: number } {
  let inCents = 0
  let outCents = 0
  for (const { entry, amountCents } of landings) {
    if (entry.kind === 'transfer') continue
    if (amountCents > 0) inCents += amountCents
    else outCents += amountCents
  }
  return { inCents, outCents }
}

export type DayLookup = (month: Month) => ReadonlyMap<string, DayCell>

const NO_DAYS: ReadonlyMap<string, DayCell> = new Map()

/** No day of the ledger is after it. */
const NEVER = '9999-12-31'

/**
 * The day cells of any month, each projected once: an endless scroll asks for
 * them as they come by. A month not loaded yet has none.
 */
export function createDayLookup({
  data,
  timeline,
  ids,
  today,
  keep,
  balances = true,
}: {
  data: LedgerData
  timeline: Timeline
  /** The accounts counted (null = every one). */
  ids: readonly string[] | null
  today: string
  /** Narrows what a day lists; its balance stays that of the accounts. Null = everything. */
  keep: ((landing: Landing) => boolean) | null
  /** False for a ledger with only part of the entries: its balances mean nothing. */
  balances?: boolean
}): DayLookup {
  const known = balances ? balanceStart(data, timeline, ids, today) : NEVER
  const months = new Map<Month, ReadonlyMap<string, DayCell>>()
  return (month) => {
    if (!loadedFrom(data, month)) return NO_DAYS
    const cached = months.get(month)
    if (cached !== undefined) return cached
    const span = timeline.span(month, month).filter((m) => m.month === month)
    const cells = dayCells(span, ids, known)
    const shown =
      keep === null
        ? cells
        : new Map(
            [...cells].map(([day, cell]) => [
              day,
              { ...cell, landings: cell.landings.filter(keep) },
            ]),
          )
    months.set(month, shown)
    return shown
  }
}

/** First day the balance is known, over the whole ledger loaded (see `balanceKnownFrom`). */
function balanceStart(
  data: LedgerData,
  timeline: Timeline,
  ids: readonly string[] | null,
  today: string,
): string {
  const folded = firstFoldedDay(data, ids)
  if (folded !== null) return folded < today ? folded : today
  const thisMonth = today.slice(0, 7)
  const first = data.entries.reduce(
    (min, e) => (e.startMonth < min ? e.startMonth : min),
    thisMonth,
  )
  return balanceKnownFrom(timeline.span(first, thisMonth), ids, today)
}

/** Heights in the list of days (px): a day's heading, a row of it and the space after it; `older` is the notice over the first day. */
export const AGENDA_PX = { heading: 52, row: 44, gap: 28, older: 56 } as const

/** The same for what a search found: its days have no balance. */
export const FOUND_PX = { ...AGENDA_PX, heading: 34 } as const

export type ListPx = Record<keyof typeof AGENDA_PX, number>

export type AgendaDay = { cell: DayCell; top: number; height: number }

/**
 * Whether anything lands in the year after `month`. Past {@link listedMonths}
 * only what repeats with no end does, at least once a year.
 */
function goesOn(lookup: DayLookup, month: Month, marksOn: (date: string) => number): boolean {
  return monthRange(addMonths(month, 1), addMonths(month, 12)).some((m) =>
    [...lookup(m).values()].some((cell) => cell.landings.length + marksOn(cell.date) > 0),
  )
}

/**
 * Every day of the months `from`–`to` that has something, each with its place
 * in the list; and of the years after them, while what repeats goes on and the
 * list is shorter than `room`.
 */
export function agendaDays(
  lookup: DayLookup,
  from: Month,
  to: Month,
  {
    px = AGENDA_PX,
    above = 0,
    marksOn = () => 0,
    room = 0,
  }: {
    /** Heights of what draws a day. */
    px?: ListPx
    /** Room over the first day. */
    above?: number
    /** Reminders of a day, a row each: a day with only them is listed too. */
    marksOn?: (date: string) => number
    /** How long the list must be (px), if there is anything to fill it. */
    room?: number
  } = {},
): { days: AgendaDay[]; height: number } {
  const days: AgendaDay[] = []
  let top = above
  const list = (months: readonly Month[]) => {
    for (const cell of months.flatMap((month) => [...lookup(month).values()])) {
      const rows = cell.landings.length + marksOn(cell.date)
      if (rows === 0) continue
      const height = px.heading + rows * px.row + px.gap
      days.push({ cell, top, height })
      top += height
    }
  }
  list(monthRange(from, to))
  for (let end = to; top < room && goesOn(lookup, end, marksOn); end = addMonths(end, 12))
    list(monthRange(addMonths(end, 1), addMonths(end, 12)))
  return { days, height: top }
}

/**
 * The months the lists of days go through: from the first entry to the last
 * thing that lands ({@link ledgerSpan}), and past the day being shown.
 */
export function listedMonths(
  entries: readonly Entry[],
  date: string,
  today: string,
): { from: Month; to: Month } {
  const { from, to } = ledgerSpan(entries, today.slice(0, 7))
  const ahead = addMonths(date.slice(0, 7), OPEN_SERIES_HORIZON_MONTHS)
  return { from, to: ahead > to ? ahead : to }
}

/** The day on `date` or, when it has nothing, the next one that does (the last, past them all). */
export function dayFrom(days: readonly AgendaDay[], date: string): AgendaDay | undefined {
  return days.find((day) => day.cell.date >= date) ?? days.at(-1)
}

/** The day at `scrolled` px of the list. */
export function dayAt(days: readonly AgendaDay[], scrolled: number): AgendaDay | undefined {
  return days.findLast((day) => day.top <= scrolled) ?? days[0]
}

/** Whether the day ends with the accounts below zero (an unknown balance does not say so). */
export function endsNegative(cell: DayCell): boolean {
  return cell.endBalanceCents !== null && cell.endBalanceCents < 0
}
