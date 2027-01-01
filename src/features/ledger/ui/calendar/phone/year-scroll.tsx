'use client'

import {
  cellOf,
  MONTH_NAMES,
  monthWeeks,
  type DayCell,
} from '@/features/ledger/core/calendar-views'
import type { Month } from '@/features/ledger/core/month'
import { endsNegative, type DayLookup } from '@/features/ledger/core/phone-calendar'
import { cn } from '@cbrl/design'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CALENDAR_TODAY_EVENT, useCalendar } from '../context'
import { YearBalance } from '../year-balance'
import { halt, reducedMotion } from './motion'
import { useSettle } from './use-settle'

/**
 * Heights (px), measured on Apple's: the room a year's heading ends (most of it
 * sets the years apart), the heading itself and a row of three mini months.
 */
export const YEAR_NAME_PX = 150
const HEADING_PX = 76
export const MINI_ROW_PX = 148
const YEAR_PX = YEAR_NAME_PX + 4 * MINI_ROW_PX

/** Every year in one vertical scroll, three mini months to a row; a tap opens the month. */
export function YearScroll({
  years,
  lookup,
  onPass,
  onSettle,
  onMonth,
}: {
  years: { from: number; to: number }
  lookup: DayLookup
  onPass: (year: number) => void
  onSettle: (year: number) => void
  onMonth: (month: Month) => void
}) {
  const { date, today } = useCalendar()
  const root = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(Number(date.slice(0, 4)))
  const topRef = useRef(top)
  /** Whether the scroller is where `topRef` says. */
  const placed = useRef(false)

  // Leaving the screen only hides it (Next keeps it mounted) and Safari forgets the scroll: place it again.
  useLayoutEffect(
    () => () => {
      placed.current = false
    },
    [],
  )

  useLayoutEffect(() => {
    const el = root.current
    const year = Number(date.slice(0, 4))
    if (el === null || (placed.current && topRef.current === year)) return
    placed.current = true
    topRef.current = year
    setTop(year)
    el.scrollTop = rowTop(date, years.from)
  }, [date, years.from])

  useEffect(() => {
    const onToday = () => {
      const el = root.current
      if (el !== null)
        halt(el, () => {
          el.scrollTo({
            top: rowTop(today, years.from),
            behavior: reducedMotion() ? 'auto' : 'smooth',
          })
        })
    }
    window.addEventListener(CALENDAR_TODAY_EVENT, onToday)
    return () => window.removeEventListener(CALENDAR_TODAY_EVENT, onToday)
  }, [today, years.from])

  // The ref, not the state: on a slow phone the render may still be behind the finger.
  const settle = useSettle(() => {
    onSettle(topRef.current)
  })
  const count = years.to - years.from + 1

  return (
    <div
      ref={root}
      role="group"
      aria-label="Anos"
      {...settle}
      onScroll={(event) => {
        settle.onScroll()
        const index = Math.floor((event.currentTarget.scrollTop + HEADING_PX) / YEAR_PX)
        const at = years.from + Math.min(count - 1, Math.max(0, index))
        if (at === topRef.current) return
        topRef.current = at
        setTop(at)
        onPass(at)
      }}
      className="min-h-0 flex-1 [scrollbar-width:none] overflow-x-hidden overflow-y-auto overscroll-contain"
    >
      <div className="relative" style={{ height: count * YEAR_PX }}>
        {[top - 1, top, top + 1]
          .filter((year) => year >= years.from && year <= years.to)
          .map((year) => (
            <section
              key={year}
              aria-label={String(year)}
              className="absolute inset-x-0 px-5.5"
              style={{ top: (year - years.from) * YEAR_PX }}
            >
              <div
                className="flex flex-col items-center justify-end gap-1 pb-4"
                style={{ height: YEAR_NAME_PX }}
              >
                <h2
                  className={cn(
                    'text-2xl leading-none font-semibold tabular-nums',
                    today.startsWith(String(year)) && 'text-interactive',
                  )}
                >
                  {year}
                </h2>
                {/* Its line stays while the balance is not known: the year does not move. */}
                <p className="h-4 leading-4">
                  <YearBalance year={String(year)} cells={lookup(`${year}-12`)} />
                </p>
              </div>
              <div className="grid grid-cols-3 gap-x-5.5">
                {MONTH_NAMES.map((name, index) => (
                  <MiniMonth
                    key={name}
                    name={name}
                    month={`${year}-${String(index + 1).padStart(2, '0')}`}
                    cells={lookup(`${year}-${String(index + 1).padStart(2, '0')}`)}
                    onMonth={onMonth}
                  />
                ))}
              </div>
            </section>
          ))}
      </div>
    </div>
  )
}

/** The scroll with the row of `date`'s month on top. */
function rowTop(date: string, firstYear: number): number {
  const row = Math.floor((Number(date.slice(5, 7)) - 1) / 3)
  const year = (Number(date.slice(0, 4)) - firstYear) * YEAR_PX
  return year + YEAR_NAME_PX + (row === 0 ? -HEADING_PX : row * MINI_ROW_PX)
}

function MiniMonth({
  name,
  month,
  cells,
  onMonth,
}: {
  name: string
  month: Month
  cells: ReadonlyMap<string, DayCell>
  onMonth: (month: Month) => void
}) {
  const { today } = useCalendar()
  return (
    <button
      type="button"
      aria-label={`${name} de ${month.slice(0, 4)}`}
      onClick={() => onMonth(month)}
      className="focus-visible:ring-ring flex min-w-0 flex-col rounded-lg text-left outline-none focus-visible:ring-2"
      style={{ height: MINI_ROW_PX }}
    >
      <span
        className={cn(
          'h-7 text-base leading-5 font-medium',
          today.startsWith(month) && 'text-interactive',
        )}
      >
        {name}
      </span>
      <MiniDays month={month} cells={cells} today={today} />
    </button>
  )
}

/** Units of the drawing below: one is a pixel on a 390px phone. */
const DAY_W = 15
const DAY_H = 18

/**
 * The days of a mini month as a drawing, like Apple's: a month seen from afar,
 * which shrinks and grows with the screen instead of wrapping as text would.
 */
function MiniDays({
  month,
  cells,
  today,
}: {
  month: Month
  cells: ReadonlyMap<string, DayCell>
  today: string
}) {
  return (
    <svg
      data-phone-mini={month}
      viewBox={`0 0 ${7 * DAY_W} ${6 * DAY_H}`}
      preserveAspectRatio="xMinYMin"
      className="h-27 w-full fill-current tabular-nums"
      fontSize="9.5"
      fontWeight="500"
      textAnchor="middle"
      aria-hidden
    >
      {monthWeeks(month).map((week, row) =>
        week.map((day, column) => {
          if (!day.startsWith(month)) return null
          const [x, y] = [(column + 0.5) * DAY_W, (row + 0.5) * DAY_H]
          return (
            <g
              key={day}
              className={cn(
                endsNegative(cellOf(cells, day)) && 'fill-destructive',
                day === today && 'fill-interactive-foreground',
              )}
            >
              {day === today && <circle cx={x} cy={y} r="8" className="fill-interactive" />}
              <text x={x} y={y} dy="0.36em">
                {Number(day.slice(8, 10))}
              </text>
            </g>
          )
        }),
      )}
    </svg>
  )
}
