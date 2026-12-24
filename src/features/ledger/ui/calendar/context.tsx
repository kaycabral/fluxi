'use client'

import type { CalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import {
  VIEW_SLUGS,
  type CalendarViewMode,
  type DayCell,
} from '@/features/ledger/core/calendar-views'
import type { Landing } from '@/features/ledger/core/occurrence'
import type { LedgerData } from '@/features/ledger/core/view'
import { createContext, useCallback, useContext, useState } from 'react'

/** What every piece of the calendar reads: the data, the day cells and the shared actions. */
export type CalendarContextValue = {
  data: LedgerData
  view: CalendarViewMode
  date: string
  /** The filters in the URL (`calendarFilterParams`), carried by every calendar link. */
  filters: string
  /** Move to `view` on `date` (null = today), on the client. */
  goTo: (view: CalendarViewMode, date: string | null) => void
  today: string
  prefs: CalendarPrefs
  cells: ReadonlyMap<string, DayCell>
  /** Months on screen are still being read: an empty day may not be empty. */
  pending: boolean
  /** The quick add is open on this day. */
  quickDate: string | null
  openQuick: (date: string | null) => void
  /** Drag an entry to another day. */
  dragged: Landing | null
  setDragged: (landing: Landing | null) => void
  moveTo: (landing: Landing, date: string) => void
}

const CalendarContext = createContext<CalendarContextValue | null>(null)

export const CalendarProvider = CalendarContext.Provider

export function useCalendar(): CalendarContextValue {
  const value = useContext(CalendarContext)
  if (value === null) throw new Error('useCalendar must be used inside <CalendarView>')
  return value
}

/** Fired when "Hoje" is pressed, so views can re-reveal today even if the URL didn't change. */
export const CALENDAR_TODAY_EVENT = 'fluxi:calendar-today'

/** Where the calendar lives. */
export const CALENDAR_PATH = '/calendario'

/** `/calendario?modo=…&data=…&banco=…`; no `data` means today; `filters` from `calendarFilterParams`. */
export function calendarHref(view: CalendarViewMode, date: string | null, filters: string) {
  const params = new URLSearchParams({ modo: VIEW_SLUGS[view] })
  if (date !== null) params.set('data', date)
  const rest = filters === '' ? '' : `&${filters}`
  return `${CALENDAR_PATH}?${params.toString()}${rest}` as const
}

/** The landings a day shows under the prefs: paid ones only when "Mostrar pagos" is on. */
export function visibleLandings(
  cell: DayCell,
  prefs: CalendarPrefs,
  isPaid: (landing: Landing) => boolean,
): { landing: Landing; skipped: boolean }[] {
  const shown = cell.landings
    .filter((landing) => prefs.paid || !isPaid(landing))
    .map((landing) => ({ landing, skipped: false }))
  if (!prefs.skipped) return shown
  return [...shown, ...cell.skipped.map((landing) => ({ landing, skipped: true }))]
}

/**
 * Placement of every calendar popup: kept fully on screen (12px from the
 * edges, sliding along the anchor as much as needed) and never taller than
 * the room left, scrolling inside instead.
 */
export const POPUP_PLACEMENT = {
  collisionPadding: 12,
  sticky: 'always',
} as const

/** Width of the calendar popups (`POPUP_CLASS`), in px. */
function wideWidth(viewportWidth: number) {
  return Math.min(416, viewportWidth - 32)
}

/** `PopoverContent`'s default gap to the anchor, in px. */
const POPUP_SIDE_OFFSET = 4

/**
 * Side of a wide popup next to `anchor`: beside it when one side has room
 * (Radix flips right → left by itself), else below. Radix only slides a popup
 * along its side, so a side popup next to an anchor as wide as the screen (the
 * day view's column, the schedule's rows, a phone's month cell) would leave
 * the screen; below it slides sideways back in.
 */
export function popupSide(anchor: DOMRect, viewportWidth: number): 'right' | 'bottom' {
  const room = wideWidth(viewportWidth) + POPUP_SIDE_OFFSET + POPUP_PLACEMENT.collisionPadding
  return anchor.right + room <= viewportWidth || anchor.left - room >= 0 ? 'right' : 'bottom'
}

/** The side of a wide popup, measured from its anchor on each click of its trigger. */
export function usePopupSide() {
  const [side, setSide] = useState<'right' | 'bottom'>('right')
  const measure = useCallback((anchor: { getBoundingClientRect: () => DOMRect }) => {
    setSide(popupSide(anchor.getBoundingClientRect(), window.innerWidth))
  }, [])
  return [side, measure] as const
}

/**
 * Size of every calendar popup (the DS popover draws the surface): 26rem wide
 * but never wider than the viewport, never taller than the room left
 * (scrolling inside).
 */
export const POPUP_CLASS =
  'w-104 max-w-[calc(100vw-2rem)] max-h-(--radix-popover-content-available-height) overflow-y-auto'
