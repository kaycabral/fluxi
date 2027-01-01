'use client'

import { AppBarTitle } from '@/components/app-bar-title'
import type { CalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import {
  capitalize,
  cellOf,
  monthName,
  type CalendarViewMode,
} from '@/features/ledger/core/calendar-views'
import { dayLongLabel } from '@/features/ledger/core/format'
import {
  AGENDA_PX,
  dayToOpen,
  MONTH_LAYOUT_LABELS,
  phoneLevel,
  phoneYears,
  todayStep,
  type DayLookup,
  type MonthLayout,
  type PhoneDayView,
  type PhoneLevel,
} from '@/features/ledger/core/phone-calendar'
import {
  AppBarActions,
  AppBarButton,
  BottomActions,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  FloatingAction,
} from '@cbrl/design'
import {
  ChevronLeft,
  Columns2,
  Ellipsis,
  LayoutList,
  List,
  Plus,
  Rows2,
  Rows3,
  Square,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useLedgerUi } from '../../ledger-shell'
import { CALENDAR_TODAY_EVENT, useCalendar } from '../context'
import { DayScroll } from '../day-scroll'
import { DayList } from './day-list'
import { DayPager } from './day-pager'
import { MonthScroll } from './month-scroll'
import { travel } from './motion'
import { WeekdayRow } from './weekday-row'
import { YearScroll } from './year-scroll'

/** The layouts of a month, in the menu's order (the list, apart, comes last). */
const LAYOUT_ORDER: readonly MonthLayout[] = ['compact', 'stacked', 'details', 'list']
const LAYOUT_ICONS: Record<MonthLayout, LucideIcon> = {
  compact: Ellipsis,
  stacked: Rows2,
  details: Rows3,
  list: LayoutList,
}

const DAY_VIEWS = [
  { view: 'day', label: 'Um dia', icon: Square },
  { view: 'four_days', label: 'Vários dias', icon: Columns2 },
  { view: 'schedule', label: 'Lista', icon: List },
] as const satisfies readonly { view: PhoneDayView; label: string; icon: LucideIcon }[]

/**
 * The calendar on a phone, after Apple's: years, months and days are levels.
 * Months and years scroll without end, days swipe; a tap goes in (the tapped
 * piece grows into the next level) and the title in the app bar goes back out.
 * At the bottom, today, the search and the filters, and a new transaction; the
 * app bar only has the ways to see the calendar.
 * Same URL, data and prefs as the desktop's (`CalendarView`).
 */
export function PhoneCalendar({
  lookup,
  onPrefs,
  tools,
  status,
  older,
}: {
  lookup: DayLookup
  onPrefs: (prefs: CalendarPrefs) => void
  /** The search and the filters, at the bottom (they draw themselves as app bar actions). */
  tools: ReactNode
  /** The months on screen being read. */
  status: ReactNode
  /** Same, for the older ones behind the list of days; null = it is all there. */
  older: ReactNode
}) {
  const { data, view, date, today, prefs, goTo, pending } = useCalendar()
  const { openNew } = useLedgerUi()
  const level = phoneLevel(view)
  const layout = prefs.monthLayout
  /** What the title says while a finger moves the calendar; the URL follows when it stops. */
  const [passing, setPassing] = useState<string | null>(null)

  const ends = phoneYears([data.history?.first ?? today, date], today)
  const years = useMemo(() => ({ from: ends.from, to: ends.to }), [ends.from, ends.to])

  /** Stays on the level: no history entry. */
  function settle(next: string) {
    setPassing(null)
    if (next !== date) goTo(view, next, 'replace')
  }
  /** Goes one level in or out, zooming around `next`. */
  function enter(to: PhoneLevel, next: string) {
    travel(level, to, next, () => {
      setPassing(null)
      goTo(to === 'day' ? prefs.dayView : to, next === today ? null : next)
    })
  }
  /** Back to today; there already, one level further in. */
  function goToday() {
    // Still coming to rest on the month of `date`: the chosen day is the one that counts.
    const shown = passing?.slice(0, 7) === date.slice(0, 7) ? date : (passing ?? date)
    const step = todayStep(level, shown, today, layout === 'list')
    if (step !== 'back') {
      enter(step, today)
      return
    }
    // Pages say nothing on the way back; the scrolls say what they pass.
    if (level === 'day') setPassing(null)
    if (date !== today) goTo(view, null, 'replace')
    window.dispatchEvent(new Event(CALENDAR_TODAY_EVENT))
  }

  const current = passing ?? date
  const parent: PhoneLevel = level === 'day' ? 'month' : 'year'

  return (
    <section
      aria-label="Transações"
      aria-busy={pending || undefined}
      data-fills-viewport=""
      className="bg-background relative flex h-full flex-col"
    >
      <AppBarTitle>
        <Title date={current} level={level} onUp={() => enter(parent, current)} />
      </AppBarTitle>
      <AppBarActions>
        {level !== 'year' && (
          <ViewMenu
            level={level}
            onLayout={(next) =>
              travel(level, level, date, () => onPrefs({ ...prefs, monthLayout: next }))
            }
            onView={(next) => travel(level, level, date, () => goTo(next, date, 'replace'))}
          />
        )}
      </AppBarActions>
      {status !== null && (
        <div className="bg-background/80 absolute inset-x-0 top-8 z-20 mx-auto w-fit rounded-full px-3">
          {status}
        </div>
      )}

      {/* Over the weeks of a month and the week of a day: it stays while they change. */}
      {level !== 'year' && view !== 'schedule' && <WeekdayRow />}
      <div data-phone-stage="" className="relative min-h-0 flex-1 overflow-hidden">
        <div data-phone-scene="" className="absolute inset-0 flex flex-col">
          {level === 'year' && (
            <YearScroll
              years={years}
              lookup={lookup}
              onPass={(year) => setPassing(`${year}-01-01`)}
              onSettle={(year) =>
                settle(date.startsWith(String(year)) ? date : dayInYear(year, today))
              }
              onMonth={(month) => enter('month', dayToOpen(month, today))}
            />
          )}
          {level === 'month' && (
            <>
              <MonthScroll
                years={years}
                layout={layout}
                lookup={lookup}
                onPass={(month) => setPassing(`${month}-01`)}
                onSettle={(month) =>
                  settle(date.startsWith(month) ? date : dayToOpen(month, today))
                }
                onDay={(day) => (layout === 'list' ? settle(day) : enter('day', day))}
              />
              {layout === 'list' && (
                <div className="border-border-subtle min-h-0 flex-1 overflow-y-auto overscroll-contain border-t">
                  <DayList cell={cellOf(lookup(date.slice(0, 7)), date)} />
                </div>
              )}
            </>
          )}
          {level === 'day' &&
            (view === 'schedule' ? (
              <DayScroll
                lookup={lookup}
                px={AGENDA_PX}
                end={112}
                older={older}
                onPass={setPassing}
                onDay={settle}
              >
                {(cell) => <DayList cell={cell} listed="all" />}
              </DayScroll>
            ) : (
              <DayPager
                columns={view === 'four_days' ? 2 : 1}
                lookup={lookup}
                onPass={setPassing}
                onDay={settle}
              />
            ))}
        </div>
      </div>

      <AppBarButton
        aria-label="Hoje"
        onClick={goToday}
        className="bg-popover hover:bg-popover active:bg-accent border-border bottom-safe absolute left-4 z-20 shadow-lg [&_svg]:size-full"
      >
        <TodayGlyph today={today} />
      </AppBarButton>
      <BottomActions label="Busca e filtros">{tools}</BottomActions>
      <FloatingAction
        size="icon"
        aria-label="Nova transação"
        onClick={() => openNew(showsDay(level, layout) ? { date } : {})}
      >
        <Plus />
      </FloatingAction>
    </section>
  )
}

/** Whether one day is chosen on screen (a new transaction then starts on it). */
function showsDay(level: PhoneLevel, layout: MonthLayout): boolean {
  return level === 'day' || (level === 'month' && layout === 'list')
}

function dayInYear(year: number, today: string): string {
  return today.startsWith(String(year)) ? today : `${year}-01-01`
}

/** "QUA" over "30", drawn with the proportions of Apple's button. */
function TodayGlyph({ today }: { today: string }) {
  return (
    <svg viewBox="0 0 44 44" className="fill-current" textAnchor="middle" aria-hidden>
      <text x="22" y="17" fontSize="9.5" fontWeight="600" letterSpacing="0.3">
        {capitalize(dayLongLabel(today).slice(0, 3))}
      </text>
      <text x="22" y="33.5" fontSize="17" fontWeight="500">
        {Number(today.slice(8, 10))}
      </text>
    </svg>
  )
}

/** "‹ dezembro 2026" (one level out), or the year alone at the top. */
function Title({ date, level, onUp }: { date: string; level: PhoneLevel; onUp: () => void }) {
  const year = date.slice(0, 4)
  if (level === 'year') return <h1 className="tabular-nums">{year}</h1>
  const name = capitalize(monthName(date.slice(0, 7)))
  return (
    <h1>
      <button
        type="button"
        onClick={onUp}
        aria-label={`${name} de ${year}, voltar para ${level === 'day' ? 'o mês' : 'o ano'}`}
        className="focus-visible:ring-ring pointer-events-auto inline-flex h-11 max-w-full items-center gap-0.5 rounded-full pr-2 outline-none focus-visible:ring-2 active:opacity-60"
      >
        <ChevronLeft aria-hidden className="size-5 shrink-0" />
        <span className="truncate">
          {name} <span className="text-muted-foreground tabular-nums">{year}</span>
        </span>
      </button>
    </h1>
  )
}

function ViewMenu({
  level,
  onLayout,
  onView,
}: {
  level: 'month' | 'day'
  onLayout: (layout: MonthLayout) => void
  onView: (view: CalendarViewMode) => void
}) {
  const { view, prefs } = useCalendar()
  const dayView = DAY_VIEWS.find((option) => option.view === view) ?? DAY_VIEWS[0]
  const month = level === 'month'
  const Icon = month ? LAYOUT_ICONS[prefs.monthLayout] : dayView.icon
  const label = month ? MONTH_LAYOUT_LABELS[prefs.monthLayout] : dayView.label
  // The button is first in the pill, whichever of the pill's buttons mounts last.
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <AppBarButton aria-label={`Visualização: ${label}`} className="order-first">
          <Icon />
        </AppBarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {month ? (
          <DropdownMenuRadioGroup value={prefs.monthLayout}>
            {LAYOUT_ORDER.map((option) => {
              const OptionIcon = LAYOUT_ICONS[option]
              return (
                <DropdownMenuRadioItem
                  key={option}
                  value={option}
                  onSelect={() => onLayout(option)}
                >
                  <OptionIcon aria-hidden /> {MONTH_LAYOUT_LABELS[option]}
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>
        ) : (
          <DropdownMenuRadioGroup value={dayView.view}>
            {DAY_VIEWS.map((option) => (
              <DropdownMenuRadioItem
                key={option.view}
                value={option.view}
                onSelect={() => onView(option.view)}
              >
                <option.icon aria-hidden /> {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
