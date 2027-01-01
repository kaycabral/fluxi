import { z } from 'zod'
import { CALENDAR_VIEWS, type CalendarViewMode } from './calendar-views'
import {
  MONTH_LAYOUTS,
  PHONE_DAY_VIEWS,
  type MonthLayout,
  type PhoneDayView,
} from './phone-calendar'

/**
 * The calendar's view preferences (like Google Calendar's "Mostrar fins de
 * semana" and friends), kept in a cookie so the server renders the last view.
 */
export type CalendarPrefs = {
  /** The view `/painel` opens in when the URL names none. */
  view: CalendarViewMode
  weekends: boolean
  /** Phones: how the month shows its days. */
  monthLayout: MonthLayout
  /** Phones: how days were last seen; every way into a day opens it like this. */
  dayView: PhoneDayView
}

export const CALENDAR_PREFS_COOKIE = 'fluxi_calendar'

export const DEFAULT_CALENDAR_PREFS: CalendarPrefs = {
  view: 'month',
  weekends: true,
  monthLayout: 'list',
  dayView: 'day',
}

export const calendarPrefsSchema = z.object({
  view: z.enum(CALENDAR_VIEWS),
  weekends: z.boolean(),
  monthLayout: z.enum(MONTH_LAYOUTS),
  dayView: z.enum(PHONE_DAY_VIEWS),
})

/** Prefs from the cookie value; defaults for anything missing or malformed. */
export function parseCalendarPrefs(raw: string | undefined): CalendarPrefs {
  if (raw === undefined) return DEFAULT_CALENDAR_PREFS
  try {
    const parsed = calendarPrefsSchema.partial().safeParse(JSON.parse(raw))
    return parsed.success ? { ...DEFAULT_CALENDAR_PREFS, ...parsed.data } : DEFAULT_CALENDAR_PREFS
  } catch {
    return DEFAULT_CALENDAR_PREFS
  }
}
