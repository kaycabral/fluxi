'use client'

import { useTimeZone } from '@/components/time-zone'
import { cellOf, columnDays, isWeekend, weekdayOf } from '@/features/ledger/core/calendar-views'
import { dayLongLabel } from '@/features/ledger/core/format'
import { byHour, sharedHours } from '@/features/ledger/core/moment'
import { formatAmountFromCents } from '@cbrl/br/money'
import { cn, Popover, PopoverContent, PopoverTrigger } from '@cbrl/design'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { useRef, useState, type PointerEvent } from 'react'
import { QuickAddForm } from '../quick-add'
import { POPUP_CLASS, POPUP_PLACEMENT, useCalendar, usePopupSide } from './context'
import { dayNumberClass } from './day-number'
import { WEEKDAY_SHORT } from './day-panel'
import { EventChip } from './event-chip'
import { MarkChip, useMarks } from './mark-chip'

/**
 * Day, week and 4-day views, like Google Calendar: what the bank timed sits on
 * its hour, and the rest (planned, typed by hand, a bank that only knows the
 * day) in the whole-day strip above, never collapsed. The hours go from the
 * first with something to the last, the same for every column. Clicking an
 * empty spot creates there.
 */
export function DayColumns({ view }: { view: 'day' | 'week' | 'four_days' }) {
  const { date, prefs, cells } = useCalendar()
  const timeZone = useTimeZone()
  const days = columnDays(view, date).filter(
    (day) => view !== 'week' || prefs.weekends || !isWeekend(day),
  )
  const hours = sharedHours(
    days.map((day) => cellOf(cells, day).landings),
    timeZone,
  )
  const template = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }
  const rows = ['auto', ...hours.map(() => 'minmax(3rem, auto)'), '1fr'].join(' ')
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid border-b" style={template}>
        <span />
        {days.map((day) => (
          <ColumnHeader key={day} date={day} />
        ))}
      </div>
      <div
        className="grid min-h-0 flex-1 overflow-y-auto"
        style={{ ...template, gridTemplateRows: rows }}
      >
        <div className="text-muted-foreground row-span-full grid grid-rows-subgrid border-r text-right text-xs tabular-nums">
          {hours.map((hour, i) => (
            <span
              key={hour}
              className="border-border-subtle border-t px-2 py-1"
              style={{ gridRow: i + 2 }}
            >
              {String(hour).padStart(2, '0')}:00
            </span>
          ))}
        </div>
        {days.map((day) => (
          <Column key={day} date={day} hours={hours} />
        ))}
      </div>
    </div>
  )
}

function ColumnHeader({ date }: { date: string }) {
  const { cells, today } = useCalendar()
  const cell = cellOf(cells, date)
  const negative = cell.endBalanceCents !== null && cell.endBalanceCents < 0
  const isToday = date === today
  return (
    <div className="grid justify-items-center gap-0.5 py-2">
      <span
        className={cn(
          'text-xs font-medium',
          isToday ? 'text-interactive' : 'text-muted-foreground',
        )}
      >
        {WEEKDAY_SHORT[weekdayOf(date)]}
      </span>
      <span
        className={cn(
          'grid size-11 place-items-center rounded-full text-2xl',
          dayNumberClass({ negative, isToday }),
        )}
        aria-current={isToday ? 'date' : undefined}
      >
        {Number(date.slice(8, 10))}
      </span>
      <span className="text-muted-foreground h-4 text-xs tabular-nums">
        {cell.endBalanceCents === null ? '' : formatAmountFromCents(cell.endBalanceCents)}
      </span>
    </div>
  )
}

function Column({ date, hours }: { date: string; hours: readonly number[] }) {
  const { cells, quickDate, openQuick, dragged, setDragged, moveTo } = useCalendar()
  const [over, setOver] = useState(false)
  const cell = cellOf(cells, date)
  const timeZone = useTimeZone()
  const { untimed, hours: timed } = byHour(cell.landings, timeZone)
  const quick = quickDate === date
  const marks = useMarks()(date)
  const canDrop = dragged !== null && dragged.month === date.slice(0, 7)
  const anchor = useClickAnchor()
  const [side, measureSide] = usePopupSide()
  return (
    <div
      role="group"
      aria-label={`Dia ${dayLongLabel(date)}`}
      onDragOver={(e) => {
        if (!canDrop) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const landing = dragged
        setDragged(null)
        if (landing !== null && canDrop) moveTo(landing, date)
      }}
      className={cn(
        'relative row-span-full grid grid-rows-subgrid border-r',
        over && 'bg-interactive/10',
      )}
    >
      <Popover open={quick} onOpenChange={(open) => openQuick(open ? date : null)}>
        <PopoverPrimitive.Anchor virtualRef={anchor.virtual} />
        <PopoverTrigger asChild>
          <button
            ref={anchor.button}
            type="button"
            onPointerDown={anchor.onPointerDown}
            onKeyDown={anchor.onKeyDown}
            onClick={() => measureSide(anchor.virtual.current)}
            aria-label={`Criar transação em ${dayLongLabel(date)}`}
            className="focus-visible:ring-ring absolute inset-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset"
          />
        </PopoverTrigger>
        <PopoverContent
          side={side}
          align="start"
          {...POPUP_PLACEMENT}
          className={POPUP_CLASS}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            document.getElementById('quick-description')?.focus()
          }}
        >
          <QuickAddForm date={date} onDone={() => openQuick(null)} />
        </PopoverContent>
      </Popover>
      <div className="pointer-events-none relative row-start-1 grid min-w-0 content-start gap-0.5 p-1 *:pointer-events-auto">
        {marks.map((mark) => (
          <MarkChip key={mark.id} mark={mark} />
        ))}
        {untimed.map((landing, index) => (
          <EventChip key={`${landing.entry.id}-${index}`} landing={landing} />
        ))}
        {quick && (
          <span className="bg-interactive text-interactive-foreground h-5 truncate rounded px-1.5 text-xs leading-5">
            (Sem descrição)
          </span>
        )}
      </div>
      {hours.map((hour, i) => (
        <div
          key={hour}
          className="border-border-subtle pointer-events-none relative grid min-w-0 content-start gap-0.5 border-t px-1 py-0.5 *:pointer-events-auto"
          style={{ gridRow: i + 2 }}
        >
          {timed
            .find((each) => each.hour === hour)
            ?.landings.map((landing, index) => (
              <EventChip key={`${landing.entry.id}-${index}`} landing={landing} />
            ))}
        </div>
      ))}
    </div>
  )
}

/**
 * Where the quick add of a column opens: at the spot clicked, like Google
 * Calendar (the column runs the whole height, and in the day view the whole
 * width, so its own box leaves no room around it). Opened from the keyboard,
 * beside the column's top. Kept relative to the column so it follows a scroll.
 */
function useClickAnchor() {
  const button = useRef<HTMLButtonElement>(null)
  const point = useRef<{ x: number; y: number } | null>(null)
  const virtual = useRef({
    getBoundingClientRect: () => {
      const box = button.current?.getBoundingClientRect() ?? new DOMRect()
      const at = point.current ?? { x: box.width, y: 0 }
      return new DOMRect(box.left + at.x, box.top + at.y, 0, 0)
    },
  })
  return {
    button,
    virtual,
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      const box = event.currentTarget.getBoundingClientRect()
      point.current = { x: event.clientX - box.left, y: event.clientY - box.top }
    },
    onKeyDown: () => {
      point.current = null
    },
  }
}
