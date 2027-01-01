'use client'

import type { AssetMark } from '@/features/assets/core/assets'
import { changeDayAction } from '@/features/ledger/adapters/actions/entries'
import { decisionAccountIds } from '@/features/ledger/core/account-filter'
import { CALENDAR_PREFS_COOKIE, type CalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import {
  closedSearchParams,
  parseCalendarUrl,
  searchTextOf,
  searchUrlParams,
} from '@/features/ledger/core/calendar-url'
import {
  balanceKnownFrom,
  CALENDAR_VIEWS,
  dayCells,
  shiftDate,
  todayView,
  VIEW_SHORTCUTS,
  viewMonths,
  viewTitle,
  withDateMoves,
  type CalendarViewMode,
  type DateMove,
} from '@/features/ledger/core/calendar-views'
import { describeOccurrenceChange } from '@/features/ledger/core/entry-form'
import {
  calendarTarget,
  EVERYTHING,
  firstFoldedDay,
  loadedFrom,
} from '@/features/ledger/core/history'
import type { Landing } from '@/features/ledger/core/occurrence'
import { phoneDayView } from '@/features/ledger/core/phone-calendar'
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
import { AppBarActions, AppBarButton } from '@cbrl/design'
import { Search } from 'lucide-react'
import { useEffect, useMemo, useOptimistic, useState, useTransition } from 'react'
import { toast } from 'sonner'
import {
  CALENDAR_TODAY_EVENT,
  CalendarProvider,
  type CalendarContextValue,
} from './calendar/context'
import { DayColumns } from './calendar/day-columns'
import { MonthGrid } from './calendar/month-grid'
import { PhoneCalendar } from './calendar/phone/phone-calendar'
import { PhoneCalendarSkeleton } from './calendar/phone/phone-skeleton'
import { usePhone } from './calendar/phone/use-phone'
import { ScheduleList } from './calendar/schedule-list'
import { applyCalendarSkeletonState } from './calendar/skeleton-state'
import { CalendarToolbar } from './calendar/toolbar'
import { useDayLookup } from './calendar/use-day-lookup'
import { useFreshLedger } from './calendar/use-fresh-ledger'
import { YearGrid } from './calendar/year-grid'
import { HistoryStatus } from './history-status'
import { useLedgerUi } from './ledger-shell'
import { useRememberedFilters } from './saved-filters'
import { SearchFiltersMenu } from './search-filters-menu'
import { SearchView } from './search-view'
import { calendarHref, TRANSACTIONS_PATH } from './transactions-link'
import { useLedgerHistory } from './use-ledger-history'

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
}

/** Views where a day is a box the quick add can anchor to. */
const QUICK_ADD_VIEWS: readonly CalendarViewMode[] = ['month', 'week', 'day', 'four_days']

const NO_MARKS: readonly AssetMark[] = []

/**
 * "Transações", the main view: a calendar of them, laid out like Google Calendar: a toolbar (Hoje,
 * ‹ ›, title, view menu) over the chosen view. Day, week, month, year,
 * schedule and 4 days; weekends, paid and ignored entries can be hidden or
 * shown. The balance shown is the end-of-day balance of the chosen accounts
 * (by default every account).
 *
 * The view, the date and the filters live in the URL (`parseCalendarUrl`) and
 * change on the client, over the ledger already loaded: no server request but for older months, read
 * ahead in the background (`useLedgerHistory`).
 *
 * Searching is a mode over it, as in Apple's Calendar: it lists what it finds
 * in the whole ledger, whatever the filters (`SearchView`), and closed gives the
 * view back as it was. The URL keeps the view meanwhile, so nothing else has to.
 */
export function CalendarView({
  data: opened,
  today,
  prefs: initialPrefs,
  marks = NO_MARKS,
  filtersOwner,
}: {
  /** The ledger from the months the page opened on; older ones follow in the background. */
  data: LedgerData
  /** `YYYY-MM-DD`. */
  today: string
  prefs: CalendarPrefs
  /** Maturities of the investments (see `assetMarks`). */
  marks?: readonly AssetMark[]
  /** Whose filters these are (user and space): they are remembered per owner. */
  filtersOwner?: string
}) {
  const { openNew, requestScope, offerUndo } = useLedgerUi()
  const phone = usePhone()
  const [prefs, setPrefs] = useState(initialPrefs)
  const search = useUrlQuery(TRANSACTIONS_PATH)
  const remember = useRememberedFilters('transacoes', filtersOwner, search)
  const { view, date, query } = useMemo(
    () => parseCalendarUrl(search, { today, lastView: prefs.view }),
    [search, today, prefs.view],
  )
  const searched = searchTextOf(search)
  const searching = searched !== null
  /** The search was opened here, to type in it (not by a link). */
  const [typing, setTyping] = useState(false)
  const refreshIfOld = useFreshLedger(opened)
  // The lists go back to the first transaction.
  const listed = view === 'schedule' || searching
  const history = useLedgerHistory(opened, listed ? EVERYTHING : calendarTarget(view, date, today))
  const { data, failed, retry } = history
  const shownFrom = viewMonths(view, date).from
  const pending = !loadedFrom(data, shownFrom)
  const [quickDate, setQuickDate] = useState<string | null>(null)
  /** The day on top of the schedule while it moves; the URL follows when it stops. */
  const [passing, setPassing] = useState<string | null>(null)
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
    const all = dayCells(shown, ids, known[0])
    if (!filtered) return all
    // The balance stays that of the accounts; only what each day lists is filtered.
    const keep = (landing: Landing) => landingMatches(landing, query, data)
    return new Map(
      [...all].map(([day, cell]) => [day, { ...cell, landings: cell.landings.filter(keep) }]),
    )
  }, [data, timeline, view, date, query, filtered, today])
  const lookup = useDayLookup(data, timeline, query, today)
  const cells = useMemo(() => withDateMoves(projected, moves), [projected, moves])
  // The next loading skeleton draws this view (see `skeleton-state`).
  useEffect(() => {
    applyCalendarSkeletonState(searching ? 'search' : view, prefs, date)
  }, [searching, view, prefs, date])

  /** Remembered in a cookie, so the server (and the loading skeleton) open in the last view. */
  function savePrefs(next: CalendarPrefs) {
    setPrefs(next)
    writeBrowserCookie(CALENDAR_PREFS_COOKIE, JSON.stringify(next), { path: '/' })
  }

  /** Filters narrow what is on screen: no history entry. */
  function filterBy(nextFilters: string) {
    remember(nextFilters)
    setUrlQuery(calendarHref(view, date, nextFilters), 'replace')
    refreshIfOld()
  }

  /** Over the calendar, whatever its filters: they wait for it to close. */
  function openSearch() {
    setTyping(true)
    setUrlQuery(`${TRANSACTIONS_PATH}?${searchUrlParams(search, '')}`, 'push')
  }

  function closeSearch() {
    setTyping(false)
    const params = closedSearchParams(search)
    setUrlQuery(params === '' ? TRANSACTIONS_PATH : `${TRANSACTIONS_PATH}?${params}`, 'replace')
  }

  function go(
    nextView: CalendarViewMode,
    nextDate: string | null,
    mode: 'push' | 'replace' = 'push',
  ) {
    setQuickDate(null)
    setPassing(null)
    const dayView = (phone ? phoneDayView(nextView) : undefined) ?? prefs.dayView
    if (nextView !== prefs.view || dayView !== prefs.dayView) {
      savePrefs({ ...prefs, view: nextView, dayView })
    }
    setUrlQuery(calendarHref(nextView, nextDate, filters), mode)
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

  // Google Calendar's shortcuts: D W M Y A X switch views, T is "Hoje", J/K move, / searches.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      if (
        isTyping(event.target) ||
        document.querySelector('[role="dialog"][data-state="open"]') !== null
      )
        return
      if (searching) {
        if (event.key !== 'Escape') return
        closeSearch()
        event.preventDefault()
        return
      }
      const key = event.key.toUpperCase()
      const target = CALENDAR_VIEWS.find((v) => VIEW_SHORTCUTS[v] === key)
      if (target !== undefined) go(target, date)
      else if (key === 'T') {
        go(todayView(view, date, today), null)
        window.dispatchEvent(new Event(CALENDAR_TODAY_EVENT))
      } else if (key === 'J') go(view, shiftDate(view, date, 1))
      else if (key === 'K') go(view, shiftDate(view, date, -1))
      else if (key === '/') openSearch()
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
    // Of no account: outside every filter.
    marks: filtered ? NO_MARKS : marks,
    pending,
    quickDate,
    openQuick,
    dragged,
    setDragged,
    moveTo: (landing, target) => void moveTo(landing, target),
    detailed: false,
  }

  if (searched !== null)
    return (
      <SearchView
        calendar={value}
        history={history}
        version={opened}
        text={searched}
        focusOnOpen={typing}
        onText={(text) =>
          setUrlQuery(`${TRANSACTIONS_PATH}?${searchUrlParams(search, text)}`, 'replace')
        }
        onClose={closeSearch}
      />
    )

  const filtersMenu = (
    <SearchFiltersMenu
      data={data}
      query={query}
      chips={chips}
      screen="calendar"
      onChange={(patch) => filterBy(calendarFilterParams({ ...query, ...patch }))}
      onClear={() => filterBy('')}
    />
  )

  const older = loadedFrom(data, EVERYTHING) ? null : (
    <div className="grid h-14 place-items-center">
      <HistoryStatus failed={failed} onRetry={retry} label="Carregando as mais antigas…" />
    </div>
  )

  if (phone === true) {
    return (
      <CalendarProvider value={value}>
        <PhoneCalendar
          lookup={lookup}
          onPrefs={savePrefs}
          tools={
            <>
              <AppBarActions>
                <AppBarButton
                  aria-label="Buscar transações"
                  className="order-last"
                  onClick={openSearch}
                >
                  <Search />
                </AppBarButton>
              </AppBarActions>
              {filtersMenu}
            </>
          }
          status={pending ? <HistoryStatus failed={failed} onRetry={retry} /> : null}
          older={older}
        />
      </CalendarProvider>
    )
  }

  return (
    <CalendarProvider value={value}>
      {/* Until the browser says which one it is, CSS shows the phone's skeleton or this. */}
      {phone === null && <PhoneCalendarSkeleton />}
      <section
        aria-labelledby="calendar-title"
        aria-busy={pending || undefined}
        data-fills-viewport=""
        className="flex h-full flex-col max-md:hidden"
      >
        <CalendarToolbar
          title={viewTitle(view, passing ?? date)}
          status={pending ? <HistoryStatus failed={failed} onRetry={retry} /> : null}
          filters={filtersMenu}
          onSearch={openSearch}
          onPrefs={savePrefs}
        />
        <div className="bg-card border-border-subtle flex min-h-0 flex-1 flex-col overflow-hidden border-t md:mx-3 md:mb-3 md:rounded-xl md:border">
          {view === 'month' && <MonthGrid />}
          {(view === 'week' || view === 'day' || view === 'four_days') && (
            <DayColumns view={view} />
          )}
          {view === 'year' && <YearGrid />}
          {view === 'schedule' && (
            <ScheduleList
              lookup={lookup}
              older={older}
              onPass={setPassing}
              onDay={(day) => go(view, day, 'replace')}
            />
          )}
        </div>
      </section>
    </CalendarProvider>
  )
}
