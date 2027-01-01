'use client'

import {
  capitalize,
  cellOf,
  isWeekend,
  monthName,
  monthWeeks,
  weekdayOf,
  type DayCell,
} from '@/features/ledger/core/calendar-views'
import { dayLongLabel } from '@/features/ledger/core/format'
import { entryDot } from '@/features/ledger/core/labels'
import { addMonths, type Month } from '@/features/ledger/core/month'
import type { Landing } from '@/features/ledger/core/occurrence'
import { paymentFor } from '@/features/ledger/core/payments'
import {
  endsNegative,
  MONTH_NAME_PX,
  monthRuler,
  shortAmount,
  WEEK_PX,
  type DayLookup,
  type MonthLayout,
} from '@/features/ledger/core/phone-calendar'
import { cn } from '@cbrl/design'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ColorBar } from '../../entry-mark'
import { CALENDAR_TODAY_EVENT, useCalendar } from '../context'
import { PAID_CLASS } from '../event-chip'
import { GroupDots } from '../group-dots'
import { useMarks } from '../mark-chip'
import { halt, reducedMotion } from './motion'
import { useSettle } from './use-settle'

/** Months rendered on each side of the one on top. */
const MONTHS_AROUND = 3
/** Further than this, a month is jumped to instead of scrolled to. */
const GLIDE_MONTHS = 14

/**
 * Every month in one vertical scroll, like Apple's calendar: free scroll, or one
 * month at a time in `list` (where the grid is only as tall as the month and the
 * chosen day is listed below).
 */
export function MonthScroll({
  years,
  layout,
  lookup,
  onPass,
  onSettle,
  onDay,
}: {
  years: { from: number; to: number }
  layout: MonthLayout
  lookup: DayLookup
  /** The month on top changed under the finger. */
  onPass: (month: Month) => void
  /** Stopped on `month`. */
  onSettle: (month: Month) => void
  onDay: (date: string) => void
}) {
  const { date, today } = useCalendar()
  const month = date.slice(0, 7)
  const weekPx = WEEK_PX[layout]
  const ruler = useMemo(() => monthRuler(years.from, years.to, weekPx), [years, weekPx])
  const root = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(month)
  const topRef = useRef(month)
  /** Whether the scroller is where `topRef` says. */
  const placed = useRef(false)
  const paged = layout === 'list'

  // Leaving the screen only hides it (Next keeps it mounted) and Safari forgets the scroll: place it again.
  useLayoutEffect(
    () => () => {
      placed.current = false
    },
    [],
  )

  // Before the paint: the date's month on top, wherever the date came from. Once
  // there, scrolling is the user's (a settle reports the month it is already on).
  const rulerPlaced = useRef(ruler)
  useLayoutEffect(() => {
    const el = root.current
    if (el === null) return
    const from = topRef.current
    const sameRuler = rulerPlaced.current === ruler
    if (placed.current && from === month && sameRuler) return
    const far =
      !placed.current ||
      !sameRuler ||
      Math.abs(ruler.months.indexOf(from) - ruler.months.indexOf(month)) > GLIDE_MONTHS
    rulerPlaced.current = ruler
    placed.current = true
    if (far || reducedMotion()) {
      topRef.current = month
      el.scrollTop = ruler.topOf(month)
      setTop(month)
    } else el.scrollTo({ top: ruler.topOf(month), behavior: 'smooth' })
  }, [month, ruler])

  // "Hoje": from wherever the scroll is, even mid-fling (the date only changes when it stops).
  useEffect(() => {
    const onToday = () => {
      const el = root.current
      const home = today.slice(0, 7)
      if (el !== null)
        halt(el, () => {
          const months = ruler.months.indexOf(topRef.current) - ruler.months.indexOf(home)
          if (Math.abs(months) <= GLIDE_MONTHS && !reducedMotion()) {
            el.scrollTo({ top: ruler.topOf(home), behavior: 'smooth' })
            return
          }
          el.scrollTop = ruler.topOf(home)
          if (months === 0) return
          topRef.current = home
          setTop(home)
          onPass(home)
        })
    }
    window.addEventListener(CALENDAR_TODAY_EVENT, onToday)
    return () => window.removeEventListener(CALENDAR_TODAY_EVENT, onToday)
  }, [ruler, today, onPass])

  // The ref, not the state: on a slow phone the render may still be behind the finger.
  const settle = useSettle(() => {
    onSettle(topRef.current)
  })

  const shown = Array.from({ length: 2 * MONTHS_AROUND + 1 }, (_, i) =>
    addMonths(top, i - MONTHS_AROUND),
  ).filter((m) => ruler.months.includes(m))

  return (
    <div
      ref={root}
      role="group"
      aria-label="Meses"
      {...settle}
      onScroll={(event) => {
        settle.onScroll()
        const at = ruler.at(event.currentTarget.scrollTop)
        if (at === topRef.current) return
        topRef.current = at
        setTop(at)
        onPass(at)
      }}
      className={cn(
        'relative [scrollbar-width:none] overflow-x-hidden overflow-y-auto overscroll-contain',
        paged
          ? 'shrink-0 snap-y snap-mandatory transition-[height] duration-300 ease-out motion-reduce:transition-none'
          : 'min-h-0 flex-1',
      )}
      style={paged ? { height: monthWeeks(top).length * weekPx } : undefined}
    >
      <div className="relative" style={{ height: ruler.height + (paged ? 2 * weekPx : 0) }}>
        {paged &&
          ruler.months.map((m) => (
            <span
              key={m}
              aria-hidden
              className="absolute left-0 size-px snap-start snap-always"
              style={{ top: ruler.topOf(m) }}
            />
          ))}
        {shown.map((m) => (
          <MonthBlock
            key={m}
            month={m}
            top={ruler.topOf(m)}
            layout={layout}
            cells={lookup(m)}
            onDay={onDay}
          />
        ))}
      </div>
    </div>
  )
}

function MonthBlock({
  month,
  top,
  layout,
  cells,
  onDay,
}: {
  month: Month
  top: number
  layout: MonthLayout
  cells: ReadonlyMap<string, DayCell>
  onDay: (date: string) => void
}) {
  const { today } = useCalendar()
  const name = capitalize(monthName(month))
  // The name sits over the 1st; from Friday on it would leave the screen.
  const column = Math.min(weekdayOf(`${month}-01`), 4)
  return (
    <section
      aria-label={`${name} de ${month.slice(0, 4)}`}
      className="absolute inset-x-0"
      style={{ top: top - MONTH_NAME_PX }}
    >
      <h2
        data-phone-row={`${month} name`}
        className={cn(
          'flex items-end pb-1 pl-2 text-lg font-semibold',
          today.startsWith(month) && 'text-interactive',
        )}
        style={{ height: MONTH_NAME_PX, marginLeft: `${(column / 7) * 100}%` }}
      >
        {name}
      </h2>
      <div data-phone-month={month}>
        {monthWeeks(month).map((week) => (
          <div
            key={week[0]}
            data-phone-week=""
            data-phone-row={`${month} ${week[0]}`}
            className="grid grid-cols-7"
            style={{ height: WEEK_PX[layout] }}
          >
            {week.map((day) =>
              day.startsWith(month) ? (
                <MonthDay key={day} cell={cellOf(cells, day)} layout={layout} onDay={onDay} />
              ) : (
                <span key={day} />
              ),
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

/** The round number of a day: today filled in blue, the chosen day in the text color. */
export function DayNumber({
  date,
  selected,
  today,
  negative = false,
  className,
}: {
  date: string
  selected: boolean
  today: boolean
  /** It ends below zero: the number is red (the circle, when it is filled). */
  negative?: boolean
  className?: string
}) {
  return (
    <span
      className={cn(
        'grid size-9 place-items-center rounded-full text-lg font-medium tabular-nums transition-colors duration-150',
        isWeekend(date) && 'text-muted-foreground',
        today && 'text-interactive font-semibold',
        negative && 'text-destructive',
        selected &&
          (today
            ? 'bg-interactive text-interactive-foreground'
            : 'bg-foreground text-background font-semibold'),
        selected && negative && 'bg-destructive text-white',
        className,
      )}
    >
      {Number(date.slice(8, 10))}
    </span>
  )
}

function MonthDay({
  cell,
  layout,
  onDay,
}: {
  cell: DayCell
  layout: MonthLayout
  onDay: (date: string) => void
}) {
  const { date: chosen, today } = useCalendar()
  const items = cell.landings
  const isToday = cell.date === today
  // Only the list below makes a day "chosen"; the other layouts mark today.
  const selected = layout === 'list' ? cell.date === chosen : isToday
  const negative = endsNegative(cell)
  const marks = useMarks()(cell.date)
  const label = [
    dayLongLabel(cell.date),
    items.length > 0 && `${items.length} ${items.length === 1 ? 'transação' : 'transações'}`,
    negative && 'saldo negativo',
    ...marks.map((mark) => mark.label),
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <button
      type="button"
      data-phone-day={cell.date}
      aria-label={label}
      aria-current={isToday ? 'date' : undefined}
      aria-pressed={layout === 'list' ? selected : undefined}
      onClick={() => onDay(cell.date)}
      className={cn(
        'border-border-subtle focus-visible:ring-ring flex min-w-0 flex-col items-center gap-0.5 overflow-hidden border-t px-px pt-1 outline-none focus-visible:ring-2 focus-visible:ring-inset',
      )}
    >
      <DayNumber date={cell.date} selected={selected} today={isToday} negative={negative} />
      {items.length > 0 && <DayMarks items={items} layout={layout} />}
      {marks.length > 0 && <span aria-hidden className="bg-warning size-1.5 rounded-full" />}
    </button>
  )
}

/** The short amount with its sign; a transfer moves money, with none. */
function markAmount({ entry, amountCents }: Landing): string {
  if (entry.kind === 'transfer') return shortAmount(amountCents)
  return `${amountCents < 0 ? '-' : '+'}${shortAmount(amountCents)}`
}

/** Most lines a day has room for: bars when stacked, amounts with details. */
const MARK_LINES = { stacked: 4, details: 3 } as const

function DayMarks({ items, layout }: { items: readonly Landing[]; layout: MonthLayout }) {
  const { data } = useCalendar()
  const colorOf = (landing: Landing) => entryDot(landing.entry, data.budgetGroups)
  const fade = (landing: Landing) => paymentFor(landing, data.payments) !== undefined && PAID_CLASS

  if (layout === 'list' || layout === 'compact') {
    return <GroupDots landings={items} />
  }
  const room = MARK_LINES[layout]
  const lines = items.length > room ? items.slice(0, room - 1) : items
  const more = items.length - lines.length
  return (
    <span className="flex w-full min-w-0 flex-col gap-0.5" aria-hidden>
      {lines.map((landing, index) =>
        layout === 'stacked' ? (
          <span
            key={index}
            className={cn('h-1.5 w-full rounded-full', colorOf(landing), fade(landing))}
          />
        ) : (
          <span
            key={index}
            className={cn(
              'flex h-5 min-w-0 items-center gap-0.5 text-xs leading-5 tabular-nums',
              fade(landing),
            )}
          >
            <ColorBar entry={landing.entry} budgetGroups={data.budgetGroups} />
            <span className="truncate">{markAmount(landing)}</span>
          </span>
        ),
      )}
      {more > 0 && (
        <span className="text-muted-foreground text-center text-xs leading-4">+{more}</span>
      )}
    </span>
  )
}
