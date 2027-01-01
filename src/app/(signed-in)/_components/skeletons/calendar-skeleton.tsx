'use client'

import {
  LoadingStatus,
  SKELETON_ROOT,
  TextSkeleton,
  VisualText,
} from '@/app/(signed-in)/_components/skeletons/parts'
import {
  MONTH_NAMES,
  VIEW_LABELS,
  WEEKDAY_INITIALS,
  WEEKDAY_SHORT,
  type CalendarViewMode,
} from '@/features/ledger/core/calendar-views'
import {
  PhoneCalendarSkeleton,
  PhoneSearchSkeleton,
} from '@/features/ledger/ui/calendar/phone/phone-skeleton'
import { centeredScrollTop } from '@/features/ledger/ui/calendar/skeleton-state'
import {
  Button,
  cn,
  SearchInput,
  SegmentedControl,
  SegmentedControlItem,
  Skeleton,
} from '@cbrl/design'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Plus,
  Search,
  Settings2,
} from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

/*
 * The calendar's loading skeleton. The view (and weekends, and the month's
 * weeks) come from `<html data-cal-*>`, set before the first paint by the
 * shell's script and kept current by the calendar (`skeleton-state`), so the
 * skeleton draws every view and CSS keeps the right one: nothing swaps after
 * the first paint. Literal classes for Tailwind.
 */

/** Shows a block only in its view. */
const IN_VIEW: Record<CalendarViewMode, string> = {
  month: 'hidden [html[data-cal-view=month]_&]:flex',
  week: 'hidden [html[data-cal-view=week]_&]:flex',
  four_days: 'hidden [html[data-cal-view=four-days]_&]:flex',
  day: 'hidden [html[data-cal-view=day]_&]:flex',
  year: 'hidden [html[data-cal-view=year]_&]:grid',
  schedule: 'hidden [html[data-cal-view=schedule]_&]:block',
}

/** Weekend columns (Sunday, Saturday) drop when the prefs hide weekends. */
const WEEKEND = '[html[data-cal-weekends=off]_&]:hidden'
const SEVEN_OR_FIVE = 'grid-cols-7 [html[data-cal-weekends=off]_&]:grid-cols-5'

/** The month grid has the month's 4, 5 or 6 weeks. */
const MONTH_ROWS =
  'grid-rows-[repeat(5,minmax(5.5rem,1fr))] [html[data-cal-weeks="4"]_&]:grid-rows-[repeat(4,minmax(5.5rem,1fr))] [html[data-cal-weeks="6"]_&]:grid-rows-[repeat(6,minmax(5.5rem,1fr))]'
const FIFTH_WEEK = '[html[data-cal-weeks="4"]_&]:hidden'
const SIXTH_WEEK = 'hidden [html[data-cal-weeks="6"]_&]:flex'

const BUSY = new Set([3, 8, 11, 16, 20, 23, 29, 32])

const isWeekend = (column: number) => column === 0 || column === 6

/** `MonthGrid` loading. */
function MonthSkeleton() {
  return (
    <div className={cn('min-h-0 flex-1 flex-col', IN_VIEW.month)}>
      <div className={cn('grid border-b', SEVEN_OR_FIVE)}>
        {WEEKDAY_SHORT.map((label, column) => (
          <div
            key={label}
            className={cn(
              'text-muted-foreground py-1 text-center text-xs font-medium',
              isWeekend(column) && WEEKEND,
            )}
          >
            <VisualText text={label} />
          </div>
        ))}
      </div>
      <div className={cn('grid min-h-0 flex-1', SEVEN_OR_FIVE, MONTH_ROWS)}>
        {Array.from({ length: 42 }, (_, i) => {
          const week = Math.floor(i / 7)
          return (
            <div
              key={i}
              className={cn(
                'flex min-h-0 min-w-0 flex-col gap-0.5 overflow-hidden border-r border-b p-1',
                isWeekend(i % 7) && WEEKEND,
                week === 4 && FIFTH_WEEK,
                week === 5 && SIXTH_WEEK,
              )}
            >
              <div className="flex h-6 shrink-0 items-center justify-between gap-1">
                <Skeleton className="ml-1 h-3 w-4 rounded-sm" />
                <Skeleton className="hidden h-3 w-14 rounded-sm sm:block" />
              </div>
              {/* A few busy days: enough to tell what is coming, the same on every load. */}
              {BUSY.has(i) && <Skeleton className="h-3.5 w-4/5 rounded-sm" />}
              {BUSY.has(i) && i % 2 === 0 && <Skeleton className="mt-0.5 h-3.5 w-3/5 rounded-sm" />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** The hours, then the columns of the day views (a week drops its weekend with the prefs). */
const COLUMN_CLASSES = {
  week: 'grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] [html[data-cal-weekends=off]_&]:grid-cols-[3.5rem_repeat(5,minmax(0,1fr))]',
  four_days: 'grid-cols-[3.5rem_repeat(4,minmax(0,1fr))]',
  day: 'grid-cols-[3.5rem_minmax(0,1fr)]',
} as const

/** `DayColumns` loading: `count` columns (a week drops its weekend with the prefs). */
function ColumnsSkeleton({ view, count }: { view: 'week' | 'four_days' | 'day'; count: number }) {
  const columns = COLUMN_CLASSES[view]
  const weekendAware = (column: number) => view === 'week' && isWeekend(column) && WEEKEND
  return (
    <div className={cn('min-h-0 flex-1 flex-col', IN_VIEW[view])}>
      <div className={cn('grid border-b', columns)}>
        <span />
        {Array.from({ length: count }, (_, column) => (
          <div
            key={column}
            className={cn('grid justify-items-center gap-0.5 py-2', weekendAware(column))}
          >
            <span className="text-muted-foreground text-xs font-medium">
              {view === 'week' ? (
                <VisualText text={WEEKDAY_SHORT[column] ?? ''} />
              ) : (
                <TextSkeleton sample="Seg." />
              )}
            </span>
            <span className="grid size-11 place-items-center">
              <Skeleton className="h-6 w-7" />
            </span>
            <span className="h-4 text-xs">
              <TextSkeleton sample="000.000,00" />
            </span>
          </div>
        ))}
      </div>
      <div className={cn('grid min-h-0 flex-1', columns)}>
        <div className="border-r" />
        {Array.from({ length: count }, (_, column) => (
          <div
            key={column}
            className={cn(
              'grid min-h-full content-start gap-1.5 border-r p-1.5',
              weekendAware(column),
            )}
          >
            <Skeleton className="h-3.5 w-4/5 rounded-sm" />
            {column % 2 === 0 && <Skeleton className="h-3.5 w-3/5 rounded-sm" />}
          </div>
        ))}
      </div>
    </div>
  )
}

/** `YearGrid` loading: the twelve mini months, always six weeks, scrolled like the year view. */
function YearSkeleton() {
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = scroller.current
    const month = document.documentElement.dataset.calMonth
    const section = root?.querySelector<HTMLElement>(`[data-month-index="${month ?? ''}"]`)
    if (root && section) root.scrollTop = centeredScrollTop(root, section)
  }, [])
  return (
    <div
      ref={scroller}
      className={cn(
        'relative content-start gap-x-8 gap-y-6 overflow-y-auto p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
        IN_VIEW.year,
      )}
    >
      {MONTH_NAMES.map((name, index) => (
        <section key={name} data-month-index={index + 1} className="grid gap-1">
          <div className="flex items-baseline justify-between gap-2 px-1">
            <h2 className="text-sm font-medium">
              <VisualText text={name} />
            </h2>
            <span className="text-xs">
              <TextSkeleton sample="000.000,00" />
            </span>
          </div>
          <div className="grid grid-cols-7 text-center text-xs">
            {WEEKDAY_INITIALS.map((initial, i) => (
              <span key={`${initial}-${i}`} className="text-muted-foreground py-1">
                <VisualText text={initial} />
              </span>
            ))}
            {Array.from({ length: 42 }, (_, i) => (
              <span key={i} className="mx-auto grid h-8 w-7 place-items-center pb-1.5">
                <Skeleton className="h-2 w-3 rounded-full" />
              </span>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

/** `ScheduleList` loading: a column of days with their entries. */
function ScheduleSkeleton() {
  return (
    <div className={cn('min-h-0 flex-1 overflow-y-auto', IN_VIEW.schedule)}>
      <ScheduleRows />
    </div>
  )
}

function ScheduleRows() {
  return (
    <ol className="divide-y">
      {Array.from({ length: 12 }, (_, i) => (
        <li key={i} className="grid grid-cols-[7rem_1fr] gap-2 px-3 py-2">
          <div className="flex items-baseline gap-2 pt-1">
            <Skeleton className="h-5 w-6" />
            <span className="text-xs font-medium">
              <TextSkeleton sample="Nov., seg." />
            </span>
          </div>
          <div className="grid min-w-0 gap-0.5">
            {Array.from({ length: (i % 3) + 1 }, (_, row) => (
              <div key={row} className="flex h-9 items-center gap-2 px-2">
                <Skeleton className="h-6 w-0.75 shrink-0 rounded-full" />
                <Skeleton className="size-4 shrink-0 rounded-sm" />
                <Skeleton className={cn('h-3.5', row % 2 === 0 ? 'w-40' : 'w-28')} />
                <Skeleton className="ml-auto h-3.5 w-20" />
              </div>
            ))}
          </div>
        </li>
      ))}
    </ol>
  )
}

/** `/transacoes` loading: the toolbar and the grid of the current view, blank, or the list of a search. */
export function CalendarSkeleton() {
  return (
    <>
      <LoadingStatus />
      <div className="hidden h-full [html[data-cal-view=search]_&]:block">
        <PhoneSearchSkeleton />
        <section
          {...SKELETON_ROOT}
          data-fills-viewport=""
          className="flex h-full flex-col max-md:hidden"
        >
          <header className="flex min-h-16 items-center px-4 py-2">
            <SearchInput containerClassName="md:w-72" disabled tabIndex={-1} />
          </header>
          <div className="bg-card border-border-subtle mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
            <ScheduleRows />
          </div>
        </section>
      </div>
      <div className="contents [html[data-cal-view=search]_&]:hidden">
        <PhoneCalendarSkeleton />
        <section
          {...SKELETON_ROOT}
          data-fills-viewport=""
          className="flex h-full flex-col max-md:hidden"
        >
          <header className="flex min-h-16 flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2 md:px-4">
            <Button variant="outline" size="lg" disabled tabIndex={-1}>
              <VisualText text="Hoje" />
            </Button>
            <div className="flex items-center">
              <Button variant="ghost" size="icon-lg" disabled tabIndex={-1}>
                <ChevronLeft />
              </Button>
              <Button variant="ghost" size="icon-lg" disabled tabIndex={-1}>
                <ChevronRight />
              </Button>
            </div>
            <h1 className="text-title ml-1 font-medium">
              <TextSkeleton sample="Novembro de 2026" />
            </h1>
            <div className="ml-auto flex items-center gap-2">
              <SegmentedControl disabled tabIndex={-1} className="max-md:hidden">
                {(['day', 'week', 'month'] as const).map((view) => (
                  <SegmentedControlItem key={view} value={view} tabIndex={-1}>
                    <VisualText text={VIEW_LABELS[view]} />
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
              <Button
                variant="ghost"
                size="icon-lg"
                disabled
                tabIndex={-1}
                className="max-md:hidden"
              >
                <CalendarDays />
              </Button>
              {/* The filters. */}
              <Button
                variant="ghost"
                size="icon-lg"
                disabled
                tabIndex={-1}
                className="max-md:hidden"
              >
                <ListFilter />
              </Button>
              <Button
                variant="ghost"
                size="icon-lg"
                disabled
                tabIndex={-1}
                className="max-md:hidden"
              >
                <Search />
              </Button>
              <Button
                variant="ghost"
                size="icon-lg"
                disabled
                tabIndex={-1}
                className="max-md:hidden"
              >
                <Settings2 />
              </Button>
              <Button size="icon-lg" disabled tabIndex={-1} className="max-md:hidden">
                <Plus />
              </Button>
            </div>
          </header>
          <div className="bg-card border-border-subtle flex min-h-0 flex-1 flex-col overflow-hidden border-t md:mx-3 md:mb-3 md:rounded-xl md:border">
            <MonthSkeleton />
            <ColumnsSkeleton view="week" count={7} />
            <ColumnsSkeleton view="four_days" count={4} />
            <ColumnsSkeleton view="day" count={1} />
            <YearSkeleton />
            <ScheduleSkeleton />
          </div>
        </section>
      </div>
    </>
  )
}
