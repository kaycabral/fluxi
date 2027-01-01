import type { CalendarViewMode } from '@/features/ledger/core/calendar-views'
import { MONTH_NAMES } from '@/features/ledger/core/calendar-views'
import {
  AGENDA_PX,
  MONTH_LAYOUTS,
  WEEK_PX,
  type MonthLayout,
} from '@/features/ledger/core/phone-calendar'
import {
  AppBarActions,
  AppBarButton,
  BottomActions,
  cn,
  FloatingAction,
  SearchInput,
  Skeleton,
} from '@cbrl/design'
import { ListFilter, Plus, Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { WeekdayRow } from './weekday-row'
import { MINI_ROW_PX, YEAR_NAME_PX } from './year-scroll'

/*
 * Like the desktop's skeleton, it draws every level and CSS keeps the one on
 * `<html data-cal-*>` (`skeleton-state`): the one the calendar opens on. The
 * days of the month are known before the data, so they are the real numbers;
 * only what comes from the ledger is blank. Literal classes for Tailwind.
 */

const IN_LAYOUT: Record<MonthLayout, string> = {
  list: 'hidden [html[data-cal-layout=list]_&]:flex',
  compact: 'hidden [html[data-cal-layout=compact]_&]:flex',
  stacked: 'hidden [html[data-cal-layout=stacked]_&]:flex',
  details: 'hidden [html[data-cal-layout=details]_&]:flex',
}

const LEVELS = {
  month: 'hidden [html[data-cal-view=month]_&]:flex',
  year: 'hidden [html[data-cal-view=year]_&]:block',
  schedule: 'hidden [html[data-cal-view=schedule]_&]:block',
  fourDays: 'hidden [html[data-cal-view=four-days]_&]:flex',
  day: 'hidden [html[data-cal-view=day]_&]:flex [html[data-cal-view=week]_&]:flex',
} satisfies Partial<Record<CalendarViewMode | 'fourDays', string>>

/** The 1st under its weekday. */
const FIRST_DAY = cn(
  '[html[data-cal-first="1"]_&]:col-start-2 [html[data-cal-first="2"]_&]:col-start-3',
  '[html[data-cal-first="3"]_&]:col-start-4 [html[data-cal-first="4"]_&]:col-start-5',
  '[html[data-cal-first="5"]_&]:col-start-6 [html[data-cal-first="6"]_&]:col-start-7',
)
/** The last days, in the months that have them. */
const LAST_DAYS: Record<number, string> = {
  29: '[html[data-cal-days="28"]_&]:hidden',
  30: '[html[data-cal-days="28"]_&]:hidden [html[data-cal-days="29"]_&]:hidden',
  31: 'hidden [html[data-cal-days="31"]_&]:flex',
}

/** Drawn by CSS: hidden copies of a streaming page never answer a text query. */
const DRAWN = 'before:content-[attr(data-text)]'

/** Days that look busy: enough to tell the layout, the same on every load. */
const isBusy = (day: number) => day % 5 === 1 || day % 7 === 3

function DayMarks({ day, layout }: { day: number; layout: MonthLayout }) {
  if (!isBusy(day)) return null
  if (layout === 'stacked') return <Skeleton className="mx-px h-1.5 w-full rounded-full" />
  if (layout === 'details') return <Skeleton className="mt-1 h-3 w-4/5 rounded-sm" />
  return <Skeleton className="h-1.5 w-3 rounded-full" />
}

function MonthLevel({ layout }: { layout: MonthLayout }) {
  return (
    <div className={cn('min-h-0 flex-1 flex-col overflow-hidden', IN_LAYOUT[layout])}>
      <div className="grid shrink-0 grid-cols-7" style={{ gridAutoRows: WEEK_PX[layout] }}>
        {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
          <span
            key={day}
            className={cn(
              'border-border-subtle flex min-w-0 flex-col items-center gap-0.5 border-t px-px pt-1',
              day === 1 && FIRST_DAY,
              LAST_DAYS[day],
            )}
          >
            <span
              data-text={day}
              className={cn(
                'text-muted-foreground grid size-9 place-items-center text-lg font-medium tabular-nums',
                DRAWN,
              )}
            />
            <DayMarks day={day} layout={layout} />
          </span>
        ))}
      </div>
      {layout === 'list' && (
        <div className="border-border-subtle min-h-0 flex-1 overflow-hidden border-t px-4 pt-3">
          <DayRows rows={5} />
        </div>
      )}
    </div>
  )
}

function Line({ height, children }: { height: string; children: ReactNode }) {
  return <div className={cn('flex items-center', height)}>{children}</div>
}

/** `DayList` loading: the heading of the day and one line per transaction. */
function DayRows({
  rows,
  narrow = false,
  alone = false,
  listed = false,
}: {
  rows: number
  narrow?: boolean
  /** A day filling the screen: its balance and totals, no heading. */
  alone?: boolean
  /** One of many in the list of days. */
  listed?: boolean
}) {
  return (
    <>
      {alone ? (
        <div className="flex h-6 items-center gap-3 pb-1">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-28" />
        </div>
      ) : (
        // The lines of the real heading: the date, the balance, and (side by side) the totals.
        <div
          className={cn(
            'pb-1.5',
            !narrow && 'border-border-subtle border-b',
            listed && 'h-[52px] pt-1.5',
          )}
        >
          <Line height="h-5">
            <Skeleton className="h-3.5 w-32 max-w-full" />
          </Line>
          <Line height="h-4">
            <Skeleton className="h-3 w-20" />
          </Line>
        </div>
      )}
      {narrow && (
        <Line height="h-5">
          <Skeleton className="mb-1 h-3 w-28 max-w-full" />
        </Line>
      )}
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className={cn(
            'border-border-subtle flex items-center gap-2.5 border-b last:border-b-0',
            listed ? 'h-[44px]' : 'h-11',
          )}
        >
          <Skeleton className={cn('w-0.75 shrink-0 rounded-full', narrow ? 'h-8' : 'h-6')} />
          <Skeleton className="size-4 shrink-0 rounded-sm" />
          {/* Side by side, the amount goes under the name. */}
          <span className="-ml-1 grid gap-1.5">
            <Skeleton className={cn('h-3.5', i % 2 === 0 ? 'w-28' : 'w-20')} />
            {narrow && <Skeleton className="h-3 w-16" />}
          </span>
          {!narrow && <Skeleton className="ml-auto h-3.5 w-20" />}
        </div>
      ))}
    </>
  )
}

/** The week over the days, then one day or two side by side. */
function DayLevel({ columns, className }: { columns: 1 | 2; className: string }) {
  return (
    <div className={cn('min-h-0 flex-1 flex-col', className)}>
      <div className="border-border-subtle grid h-13 shrink-0 grid-cols-7 border-b">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="grid place-items-center">
            <Skeleton className="h-4 w-5 rounded-sm" />
          </span>
        ))}
      </div>
      <div className={cn('grid min-h-0 flex-1', columns === 2 && 'grid-cols-2')}>
        {Array.from({ length: columns }, (_, i) => (
          <div
            key={i}
            className={cn(
              'overflow-hidden pt-3',
              columns === 2 ? 'border-border-subtle border-r px-2' : 'px-4',
            )}
          >
            <DayRows rows={columns === 2 ? 4 : 6} narrow={columns === 2} alone={columns === 1} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** The row of the opened month on top, as `YearScroll` does (its `rowTop`: 74, then 150 + 148 a row). */
const YEAR_ROW = cn(
  '-mt-[74px]',
  '[html[data-cal-month="4"]_&]:-mt-[298px] [html[data-cal-month="5"]_&]:-mt-[298px] [html[data-cal-month="6"]_&]:-mt-[298px]',
  '[html[data-cal-month="7"]_&]:-mt-[446px] [html[data-cal-month="8"]_&]:-mt-[446px] [html[data-cal-month="9"]_&]:-mt-[446px]',
  '[html[data-cal-month="10"]_&]:-mt-[594px] [html[data-cal-month="11"]_&]:-mt-[594px] [html[data-cal-month="12"]_&]:-mt-[594px]',
)

function YearLevel() {
  return (
    <div className={cn('min-h-0 flex-1 overflow-hidden px-5.5', LEVELS.year)}>
      {/* Two years: from October on, the next one shows below. */}
      {[0, 1].map((year) => (
        <div key={year} className={cn(year === 0 && YEAR_ROW)}>
          <div
            className="flex flex-col items-center justify-end gap-1 pb-4"
            style={{ height: YEAR_NAME_PX }}
          >
            <Skeleton className="h-6 w-16" />
            <Skeleton className="my-0.5 h-3 w-20" />
          </div>
          <div className="grid grid-cols-3 gap-x-5.5">
            {MONTH_NAMES.map((name) => (
              <div key={name} style={{ height: MINI_ROW_PX }}>
                <span
                  data-text={name}
                  className={cn(
                    'text-muted-foreground flex h-7 text-base leading-5 font-medium',
                    DRAWN,
                  )}
                />
                <div className="grid gap-2.5 pt-1">
                  {['w-3/5 ml-auto', 'w-full', 'w-full', 'w-full', 'w-2/5'].map((width, i) => (
                    <Skeleton key={i} className={cn('h-2 rounded-full', width)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The list of days. */
function ListedDays() {
  return [2, 1, 3, 2, 1, 2].map((rows, i) => (
    <div key={i} style={{ paddingBottom: AGENDA_PX.gap }}>
      <DayRows rows={rows} listed />
    </div>
  ))
}

/** The search on a phone loading: its field over the app bar, then the list of days. */
export function PhoneSearchSkeleton() {
  return (
    <div data-fills-viewport="" aria-hidden className="h-full overflow-hidden px-4 md:hidden">
      <div className="bg-background pt-safe fixed inset-x-0 top-0 z-40">
        <div className="mb-2.5 flex h-11 items-center gap-2 px-4">
          <SearchInput containerClassName="min-w-0 flex-1" disabled tabIndex={-1} />
          <AppBarButton disabled tabIndex={-1}>
            <X />
          </AppBarButton>
        </div>
      </div>
      <ListedDays />
    </div>
  )
}

/** The phone calendar loading, on the level and in the layout it opens on. */
export function PhoneCalendarSkeleton() {
  return (
    <div data-fills-viewport="" aria-hidden className="relative flex h-full flex-col md:hidden">
      {/* The view menu (the years have none). */}
      <AppBarActions>
        <AppBarButton
          disabled
          tabIndex={-1}
          aria-hidden
          className="[html[data-cal-view=year]_&]:hidden"
        />
      </AppBarActions>
      {/* The years and the list of days have no weekdays over them. */}
      <div className="[html[data-cal-view=schedule]_&]:hidden [html[data-cal-view=year]_&]:hidden">
        <WeekdayRow />
      </div>
      <div className={cn('min-h-0 flex-1 flex-col', LEVELS.month)}>
        {MONTH_LAYOUTS.map((layout) => (
          <MonthLevel key={layout} layout={layout} />
        ))}
      </div>
      <YearLevel />
      <div className={cn('min-h-0 flex-1 overflow-hidden px-4', LEVELS.schedule)}>
        <ListedDays />
      </div>
      <DayLevel columns={2} className={LEVELS.fourDays} />
      <DayLevel columns={1} className={LEVELS.day} />
      {/* What floats at the bottom, inert: it does not blink in with the data. */}
      <AppBarButton
        disabled
        tabIndex={-1}
        className="bg-popover border-border bottom-safe absolute left-4 z-20 shadow-lg"
      />
      <BottomActions label="Busca e filtros">
        <AppBarActions>
          <AppBarButton disabled tabIndex={-1} aria-hidden>
            <ListFilter />
          </AppBarButton>
          <AppBarButton disabled tabIndex={-1} aria-hidden>
            <Search />
          </AppBarButton>
        </AppBarActions>
      </BottomActions>
      <FloatingAction size="icon" disabled tabIndex={-1} aria-hidden>
        <Plus />
      </FloatingAction>
    </div>
  )
}
