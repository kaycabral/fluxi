'use client'

import { addDays, cellOf, startOfWeek, weekdayOf } from '@/features/ledger/core/calendar-views'
import { dayLongLabel } from '@/features/ledger/core/format'
import { daysBetween, type DayLookup } from '@/features/ledger/core/phone-calendar'
import { cn } from '@cbrl/design'
import { useEffect, useState } from 'react'
import { CALENDAR_TODAY_EVENT, useCalendar } from '../context'
import { DayList } from './day-list'
import { DayNumber } from './month-scroll'
import { SnapPager } from './snap-pager'

/** Weeks the pagers reach on each side; past that they start over around the day. */
const WEEKS_AROUND = 26

/**
 * One day (or `columns` of them) filling the screen under its week: swipe the
 * page to change the day, the strip to change the week, or tap a day of it.
 */
export function DayPager({
  columns,
  lookup,
  onPass,
  onDay,
}: {
  columns: 1 | 2
  lookup: DayLookup
  /** The day under the finger. */
  onPass: (date: string) => void
  /** Stopped on (or tapped) `date`. */
  onDay: (date: string) => void
}) {
  const { date, today } = useCalendar()
  const [sliding, setSliding] = useState<string | null>(null)
  const [first, setFirst] = useState(() => firstDay(date))
  const count = (2 * WEEKS_AROUND + 1) * 7
  const index = daysBetween(first, date)
  // Out of reach (a far jump): start over around it.
  if (index < 7 || index >= count - 7) setFirst(firstDay(date))

  const home = daysBetween(first, today)
  // "Hoje" mid-swipe: the day under the finger no longer counts.
  useEffect(() => {
    const onToday = () => setSliding(null)
    window.addEventListener(CALENDAR_TODAY_EVENT, onToday)
    return () => window.removeEventListener(CALENDAR_TODAY_EVENT, onToday)
  }, [])

  const day = sliding ?? date
  const stop = (next: string) => {
    setSliding(null)
    onDay(next)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SnapPager
        key={`weeks-${first}`}
        label="Semanas"
        count={count / 7}
        index={Math.floor(daysBetween(first, day) / 7)}
        home={Math.floor(home / 7)}
        onSettle={(week) => stop(addDays(first, week * 7 + weekdayOf(day)))}
        className="border-border-subtle shrink-0 border-b"
      >
        {(week) => {
          const start = addDays(first, week * 7)
          return (
            <div
              className="relative grid h-13 grid-cols-7 pt-1"
              data-phone-strip={start === startOfWeek(day) ? '' : undefined}
            >
              {columns > 1 && <Span from={daysBetween(start, day)} days={columns} />}
              {Array.from({ length: 7 }, (_, i) => addDays(start, i)).map((each) => {
                const offset = daysBetween(day, each)
                const selected = offset >= 0 && offset < columns
                const balance = cellOf(lookup(each.slice(0, 7)), each).endBalanceCents
                return (
                  <button
                    key={each}
                    type="button"
                    aria-label={dayLongLabel(each)}
                    aria-current={each === today ? 'date' : undefined}
                    aria-pressed={selected}
                    onClick={() => stop(each)}
                    className="focus-visible:ring-ring relative grid justify-items-center rounded-lg outline-none focus-visible:ring-2"
                  >
                    <DayNumber
                      date={each}
                      // Several days share one shape under them: only today keeps its circle.
                      selected={selected && (columns === 1 || each === today)}
                      today={each === today}
                      // A day on its own has no heading to say it.
                      negative={balance !== null && balance < 0}
                      className={cn(selected && columns > 1 && 'font-semibold')}
                    />
                  </button>
                )
              })}
            </div>
          )
        }}
      </SnapPager>
      <SnapPager
        key={`days-${first}-${columns}`}
        label="Dias"
        count={count}
        index={index}
        home={home}
        perView={columns}
        onSlide={(i) => {
          const next = addDays(first, i)
          setSliding(next)
          onPass(next)
        }}
        onSettle={(i) => stop(addDays(first, i))}
        className="min-h-0 flex-1"
      >
        {(i) => {
          const each = addDays(first, i)
          return (
            <div
              className={cn(
                'h-full overflow-y-auto overscroll-y-contain',
                columns > 1 && 'border-border-subtle border-r',
              )}
            >
              <DayList cell={cellOf(lookup(each.slice(0, 7)), each)} totals narrow={columns > 1} />
            </div>
          )
        }}
      </SnapPager>
    </div>
  )
}

/** The pill joining the days on screen, from column `from` of a week (it may start or end in another). */
function Span({ from, days }: { from: number; days: number }) {
  const [start, end] = [Math.max(0, from), Math.min(7, from + days)]
  if (start >= end) return null
  return (
    <span
      aria-hidden
      className={cn(
        'bg-accent absolute top-1 h-9',
        from >= 0 && 'rounded-l-full',
        from + days <= 7 && 'rounded-r-full',
      )}
      style={{
        // It hugs the round numbers (2.25rem) of the first and of the last day.
        left: from < 0 ? 0 : `calc(${((start + 0.5) / 7) * 100}% - 1.125rem)`,
        right: from + days > 7 ? 0 : `calc(${((6.5 - (end - 1)) / 7) * 100}% - 1.125rem)`,
      }}
    />
  )
}

function firstDay(date: string): string {
  return addDays(startOfWeek(date), -7 * WEEKS_AROUND)
}
