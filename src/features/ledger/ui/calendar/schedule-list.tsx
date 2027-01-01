'use client'

import {
  capitalize,
  shortMonth,
  WEEKDAY_SHORT,
  weekdayOf,
  type DayCell,
} from '@/features/ledger/core/calendar-views'
import { dayHeading, monthTitle } from '@/features/ledger/core/format'
import { endsNegative, type ListPx } from '@/features/ledger/core/phone-calendar'
import { cn } from '@cbrl/design'
import type { ComponentProps } from 'react'
import { useCalendar } from './context'
import { dayNumberClass } from './day-number'
import { DayScroll } from './day-scroll'
import { EventChip } from './event-chip'
import { MarkChip, useMarks } from './mark-chip'

/** `ScheduleDay`'s heights (px): its padding, a row with the space under it, the line below. */
const SCHEDULE_PX: ListPx = { heading: 16, row: 38, gap: 1, older: 56 }

/**
 * "Programação": one row per day that has something, in the same endless scroll
 * as the phone's list; past days are faded, like Google Calendar.
 */
export function ScheduleList(
  props: Omit<ComponentProps<typeof DayScroll>, 'px' | 'end' | 'children'>,
) {
  return (
    <DayScroll {...props} px={SCHEDULE_PX} end={16}>
      {(cell) => <ScheduleDay cell={cell} />}
    </DayScroll>
  )
}

function ScheduleDay({ cell }: { cell: DayCell }) {
  const { date, landings } = cell
  const { today } = useCalendar()
  const marks = useMarks()(date)
  return (
    <section
      aria-label={dayHeading(date, today)}
      className={cn(
        'grid h-full grid-cols-[7rem_1fr] gap-2 px-3 py-2 shadow-[0_1px_0_var(--border)]',
        date < today && 'opacity-60',
      )}
    >
      <div className="flex items-baseline gap-2 pt-1">
        <span
          className={cn(
            'grid size-8 place-items-center rounded-full text-xl',
            dayNumberClass({ negative: endsNegative(cell), isToday: date === today }),
          )}
        >
          {Number(date.slice(8, 10))}
        </span>
        <span className="text-muted-foreground text-xs font-medium">
          {date.slice(0, 4) === today.slice(0, 4)
            ? capitalize(shortMonth(date.slice(0, 7)))
            : monthTitle(date.slice(0, 7))}
          , {WEEKDAY_SHORT[weekdayOf(date)]?.toLowerCase()}
        </span>
      </div>
      <div className="grid min-w-0 content-start gap-0.5 *:h-9 *:min-h-0">
        {marks.map((mark) => (
          <MarkChip key={mark.id} mark={mark} variant="row" />
        ))}
        {landings.map((landing, index) => (
          <EventChip key={`${landing.entry.id}-${index}`} landing={landing} variant="row" />
        ))}
      </div>
    </section>
  )
}
