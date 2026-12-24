'use client'

import { changeDayAction } from '@/features/ledger/adapters/actions/entries'
import { decisionAccountIds } from '@/features/ledger/core/account-filter'
import { CALENDAR_PREFS_COOKIE, type CalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import { parseCalendarUrl } from '@/features/ledger/core/calendar-url'
import {
  balanceKnownFrom,
  CALENDAR_VIEWS,
  dayCells,
  shiftDate,
  VIEW_LABELS,
  VIEW_SHORTCUTS,
  viewMonths,
  viewTitle,
  withDateMoves,
  type CalendarViewMode,
  type DateMove,
} from '@/features/ledger/core/calendar-views'
import { describeOccurrenceChange } from '@/features/ledger/core/entry-form'
import { calendarTarget, firstFoldedDay, loadedFrom } from '@/features/ledger/core/history'
import type { Landing } from '@/features/ledger/core/occurrence'
import type { EditScope } from '@/features/ledger/core/scoped-edit'
import {
  activeFilters,
  calendarFilterParams,
  landingMatches,
  searchAccountIds,
} from '@/features/ledger/core/search'
import { createTimeline, targetFor, type LedgerData } from '@/features/ledger/core/view'
import { setUrlQuery, useUrlQuery } from '@/hooks/use-url-query'
import { writeBrowserCookie } from '@/lib/browser-cookie'
import {
  AppBarActions,
  AppBarButton,
  Button,
  DatePickerButton,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  FloatingAction,
  SegmentedControl,
  SegmentedControlItem,
} from '@cbrl/design'
import { CalendarRange, ChevronLeft, ChevronRight, Plus, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useOptimistic, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { CalendarLink } from './calendar/calendar-link'
import {
  CALENDAR_PATH,
  CALENDAR_TODAY_EVENT,
  calendarHref,
  CalendarProvider,
  type CalendarContextValue,
} from './calendar/context'
import { DayColumns } from './calendar/day-columns'
import { MonthGrid } from './calendar/month-grid'
import { ScheduleList } from './calendar/schedule-list'
import { applyCalendarSkeletonState } from './calendar/skeleton-state'
import { useFreshLedger } from './calendar/use-fresh-ledger'
import { YearGrid } from './calendar/year-grid'
import { HistoryStatus } from './history-status'
import { useLedgerUi } from './ledger-shell'
import { useRememberedFilters } from './saved-filters'
import { SearchFiltersMenu } from './search-filters-menu'
import { useLedgerHistory } from './use-ledger-history'

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
}

/** Views where a day is a box the quick add can anchor to. */
const QUICK_ADD_VIEWS: readonly CalendarViewMode[] = ['month', 'week', 'day', 'four_days']

/**
 * "Calendário", the main view, laid out like Google Calendar: a toolbar (Hoje,
 * ‹ ›, title, view menu) over the chosen view. Day, week, month, year,
 * schedule and 4 days; weekends, paid and ignored entries can be hidden or
 * shown. The balance shown is the end-of-day balance of the chosen accounts
 * (by default every account).
 *
 * The view, the date and the filters live in the URL (`parseCalendarUrl`) and
 * change on the client, over the ledger already loaded: no server request but for older months, read
 * ahead in the background (`useLedgerHistory`).
 */
export function CalendarView({
  data: opened,
  today,
  prefs: initialPrefs,
  filtersOwner,
}: {
  /** The ledger from the months the page opened on; older ones follow in the background. */
  data: LedgerData
  /** `YYYY-MM-DD`. */
  today: string
  prefs: CalendarPrefs
  /** Whose filters these are (user and space): they are remembered per owner. */
  filtersOwner?: string
}) {
  const { openNew, requestScope, offerUndo } = useLedgerUi()
  const [prefs, setPrefs] = useState(initialPrefs)
  const search = useUrlQuery(CALENDAR_PATH)
  const remember = useRememberedFilters('calendario', filtersOwner, search)
  const { view, date, query } = useMemo(
    () => parseCalendarUrl(search, { today, lastView: prefs.view }),
    [search, today, prefs.view],
  )
  const refreshIfOld = useFreshLedger(opened)
  const { data, failed, retry } = useLedgerHistory(opened, calendarTarget(view, date, today))
  const shownFrom = viewMonths(view, date).from
  const pending = !loadedFrom(data, shownFrom)
  const [quickDate, setQuickDate] = useState<string | null>(null)
  const [dragged, setDragged] = useState<Landing | null>(null)
  const [moves, addMove] = useOptimistic<DateMove[], DateMove>([], (current, move) => [
    ...current,
    move,
  ])
  const [, startTransition] = useTransition()
  const filters = calendarFilterParams(query)
  const chips = activeFilters(query, data)
  const filtered = chips.length > 0

  const timeline = useMemo(() => createTimeline(data), [data])
  const projected = useMemo(() => {
    const { from, to } = viewMonths(view, date)
    const ids = searchAccountIds(query, data.accounts) ?? decisionAccountIds('', data.accounts)
    const span = timeline.span(from, to)
    const shown = span.filter((m) => m.month >= from && loadedFrom(data, m.month))
    const known = [balanceKnownFrom(span, ids, today), firstFoldedDay(data, ids) ?? today].sort()
    const all = dayCells(shown, ids, data, known[0])
    if (!filtered) return all
    // The balance stays that of the accounts; only what each day lists is filtered.
    const keep = (landing: Landing) => landingMatches(landing, query, data)
    return new Map(
      [...all].map(([day, cell]) => [
        day,
        { ...cell, landings: cell.landings.filter(keep), skipped: cell.skipped.filter(keep) },
      ]),
    )
  }, [data, timeline, view, date, query, filtered, today])
  const cells = useMemo(() => withDateMoves(projected, moves), [projected, moves])
  // The next loading skeleton draws this view (see `skeleton-state`).
  useEffect(() => {
    applyCalendarSkeletonState(view, prefs.weekends, date)
  }, [view, prefs.weekends, date])

  /** Remembered in a cookie, so the server (and the loading skeleton) open in the last view. */
  function savePrefs(next: CalendarPrefs) {
    setPrefs(next)
    writeBrowserCookie(CALENDAR_PREFS_COOKIE, JSON.stringify(next), { path: '/' })
  }

  /** Filters narrow what is on screen: no history entry, like `/transacoes`. */
  function filterBy(nextFilters: string) {
    remember(nextFilters)
    setUrlQuery(calendarHref(view, date, nextFilters), 'replace')
    refreshIfOld()
  }

  function go(nextView: CalendarViewMode, nextDate: string | null) {
    setQuickDate(null)
    if (nextView !== prefs.view) savePrefs({ ...prefs, view: nextView })
    setUrlQuery(calendarHref(nextView, nextDate, filters), 'push')
    refreshIfOld()
  }

  async function moveTo(landing: Landing, target: string) {
    const day = Number(target.slice(8, 10))
    if (target.slice(0, 7) !== landing.month || day === landing.day) return
    // Ask before the transition: updates inside an async transition commit only when it ends.
    let scope: EditScope | null = null
    if (landing.entry.recurrence !== 'none') {
      scope = await requestScope({
        kind: 'edit',
        description: describeOccurrenceChange(targetFor(data, landing), landing.competence, {
          day,
        }),
      })
      if (scope === null) return
    }
    startTransition(async () => {
      addMove({ entryId: landing.entry.id, competence: landing.competence, date: target })
      const result = await changeDayAction({
        entryId: landing.entry.id,
        month: landing.competence,
        day,
        scope,
      })
      if (!result.ok) toast.error(result.error)
      else offerUndo(result, 'Transação movida.')
    })
  }

  function openQuick(day: string | null) {
    if (day !== null && !QUICK_ADD_VIEWS.includes(view)) {
      openNew({ date: day })
      return
    }
    setQuickDate(day)
  }

  // Google Calendar's shortcuts: D W M Y A X switch views, T goes to today, J/K move.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      if (
        isTyping(event.target) ||
        document.querySelector('[role="dialog"][data-state="open"]') !== null
      )
        return
      const key = event.key.toUpperCase()
      const target = CALENDAR_VIEWS.find((v) => VIEW_SHORTCUTS[v] === key)
      if (target !== undefined) go(target, date)
      else if (key === 'T') {
        go(view, null)
        window.dispatchEvent(new Event(CALENDAR_TODAY_EVENT))
      } else if (key === 'J') go(view, shiftDate(view, date, 1))
      else if (key === 'K') go(view, shiftDate(view, date, -1))
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const value: CalendarContextValue = {
    data,
    view,
    date,
    filters,
    goTo: go,
    today,
    prefs,
    cells,
    pending,
    quickDate,
    openQuick,
    dragged,
    setDragged,
    moveTo: (landing, target) => void moveTo(landing, target),
  }

  return (
    <CalendarProvider value={value}>
      <section
        aria-labelledby="calendar-title"
        aria-busy={pending || undefined}
        data-fills-viewport=""
        className="flex h-full flex-col"
      >
        <header className="flex min-h-16 flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2 md:px-4">
          <Button variant="outline" size="lg" asChild>
            <CalendarLink
              view={view}
              date={null}
              aria-keyshortcuts="T"
              onClick={() => window.dispatchEvent(new Event(CALENDAR_TODAY_EVENT))}
            >
              Hoje
            </CalendarLink>
          </Button>
          <div className="flex items-center">
            <Button variant="ghost" size="icon-lg" asChild>
              <CalendarLink
                view={view}
                date={shiftDate(view, date, -1)}
                aria-label="Anterior"
                aria-keyshortcuts="K"
              >
                <ChevronLeft />
              </CalendarLink>
            </Button>
            <Button variant="ghost" size="icon-lg" asChild>
              <CalendarLink
                view={view}
                date={shiftDate(view, date, 1)}
                aria-label="Próximo"
                aria-keyshortcuts="J"
              >
                <ChevronRight />
              </CalendarLink>
            </Button>
          </div>
          <h1 id="calendar-title" className="text-title ml-1 font-medium">
            {viewTitle(view, date)}
          </h1>
          {pending && <HistoryStatus failed={failed} onRetry={retry} />}
          <div className="ml-auto flex items-center gap-2">
            <SegmentedControl
              aria-label="Visualização"
              value={SEGMENT_VIEWS.includes(view) ? view : ''}
              className="max-md:hidden"
            >
              {SEGMENT_VIEWS.map((option) => (
                <SegmentedControlItem key={option} value={option} onClick={() => go(option, date)}>
                  {VIEW_LABELS[option]}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            <DatePickerButton
              label="Ir para a data"
              align="end"
              className="max-md:hidden"
              value={fromIso(date)}
              today={() => fromIso(today)}
              onValueChange={(picked) => {
                const day = toIso(picked)
                if (day === today) {
                  go(view, null)
                  window.dispatchEvent(new Event(CALENDAR_TODAY_EVENT))
                } else go(view, day)
              }}
            />
            <SearchFiltersMenu
              data={data}
              query={query}
              chips={chips}
              screen="calendar"
              onChange={(patch) => filterBy(calendarFilterParams({ ...query, ...patch }))}
              onClear={() => filterBy('')}
            />
            <ViewMenu
              view={view}
              prefs={prefs}
              onView={(next) => go(next, date)}
              onPrefs={savePrefs}
            />
            {/* Phones: the create action floats (below). */}
            <Button
              size="lg"
              onClick={() => openNew()}
              aria-keyshortcuts="N"
              className="max-md:hidden"
            >
              <Plus /> Nova transação
            </Button>
          </div>
        </header>
        <FloatingAction onClick={() => openNew()}>
          <Plus /> Nova transação
        </FloatingAction>
        <div className="bg-card border-border-subtle flex min-h-0 flex-1 flex-col overflow-hidden border-t md:mx-3 md:mb-3 md:rounded-xl md:border">
          {view === 'month' && <MonthGrid />}
          {(view === 'week' || view === 'day' || view === 'four_days') && (
            <DayColumns view={view} />
          )}
          {view === 'year' && <YearGrid />}
          {view === 'schedule' && <ScheduleList />}
        </div>
      </section>
    </CalendarProvider>
  )
}

/** The views the toolbar's segmented control offers (the rest live in the view menu). */
const SEGMENT_VIEWS: readonly CalendarViewMode[] = ['day', 'week', 'month']

function fromIso(iso: string): Date {
  return new Date(`${iso}T00:00:00`)
}

function toIso(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

/** Google Calendar's view menu: the views with their shortcuts, then the "Mostrar …" switches. */
function ViewMenu({
  view,
  prefs,
  onView,
  onPrefs,
}: {
  view: CalendarViewMode
  prefs: CalendarPrefs
  onView: (view: CalendarViewMode) => void
  onPrefs: (prefs: CalendarPrefs) => void
}) {
  const label = `Visualização: ${VIEW_LABELS[view]}`
  const content = (
    <DropdownMenuContent align="end" className="w-60">
      <DropdownMenuRadioGroup
        value={view}
        onValueChange={(next) => {
          const option = CALENDAR_VIEWS.find((v) => v === next)
          if (option) onView(option)
        }}
      >
        {CALENDAR_VIEWS.map((option) => (
          <DropdownMenuRadioItem key={option} value={option}>
            {VIEW_LABELS[option]}
            <DropdownMenuShortcut>{VIEW_SHORTCUTS[option]}</DropdownMenuShortcut>
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem
        checked={prefs.weekends}
        onCheckedChange={(checked) => onPrefs({ ...prefs, weekends: checked === true })}
      >
        Mostrar fins de semana
      </DropdownMenuCheckboxItem>
      <DropdownMenuCheckboxItem
        checked={prefs.paid}
        onCheckedChange={(checked) => onPrefs({ ...prefs, paid: checked === true })}
      >
        Mostrar pagos e recebidos
      </DropdownMenuCheckboxItem>
      <DropdownMenuCheckboxItem
        checked={prefs.skipped}
        onCheckedChange={(checked) => onPrefs({ ...prefs, skipped: checked === true })}
      >
        Mostrar ignorados
      </DropdownMenuCheckboxItem>
    </DropdownMenuContent>
  )
  return (
    <>
      {/* Phones: a round button on the right of the app bar. */}
      <AppBarActions>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <AppBarButton aria-label={label}>
              <CalendarRange />
            </AppBarButton>
          </DropdownMenuTrigger>
          {content}
        </DropdownMenu>
      </AppBarActions>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-lg" aria-label={label} className="max-md:hidden">
            <Settings2 />
          </Button>
        </DropdownMenuTrigger>
        {content}
      </DropdownMenu>
    </>
  )
}
