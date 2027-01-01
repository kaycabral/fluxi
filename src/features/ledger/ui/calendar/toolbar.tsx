'use client'

import type { CalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import {
  shiftDate,
  todayView,
  VIEW_LABELS,
  type CalendarViewMode,
} from '@/features/ledger/core/calendar-views'
import { Button, DatePickerButton, SegmentedControl, SegmentedControlItem } from '@cbrl/design'
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLedgerUi } from '../ledger-shell'
import { CalendarLink } from './calendar-link'
import { CALENDAR_TODAY_EVENT, useCalendar } from './context'
import { ViewMenu } from './view-menu'
import { YearBalance } from './year-balance'

/** The views the toolbar's segmented control offers (the rest live in the view menu). */
const SEGMENT_VIEWS: readonly CalendarViewMode[] = ['day', 'week', 'month']

function fromIso(iso: string): Date {
  return new Date(`${iso}T00:00:00`)
}

function toIso(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

/** The desktop calendar's bar: where it is, the views, the filters and the search. */
export function CalendarToolbar({
  title,
  status,
  filters,
  onSearch,
  onPrefs,
}: {
  title: string
  /** The months on screen being read. */
  status: ReactNode
  filters: ReactNode
  onSearch: () => void
  onPrefs: (prefs: CalendarPrefs) => void
}) {
  const { view, date, today, prefs, cells, goTo } = useCalendar()
  const { openNew } = useLedgerUi()
  return (
    <header className="flex min-h-16 flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2 md:px-4">
      <Button variant="outline" size="lg" asChild>
        <CalendarLink
          view={todayView(view, date, today)}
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
        {title}
      </h1>
      {view === 'year' && <YearBalance year={date.slice(0, 4)} cells={cells} className="ml-1" />}
      {status}
      <div className="ml-auto flex items-center gap-2">
        <SegmentedControl
          aria-label="Visualização"
          value={SEGMENT_VIEWS.includes(view) ? view : ''}
        >
          {SEGMENT_VIEWS.map((option) => (
            <SegmentedControlItem key={option} value={option} onClick={() => goTo(option, date)}>
              {VIEW_LABELS[option]}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <DatePickerButton
          label="Ir para a data"
          align="end"
          value={fromIso(date)}
          today={() => fromIso(today)}
          onValueChange={(picked) => {
            const day = toIso(picked)
            if (day === today) {
              goTo(view, null)
              window.dispatchEvent(new Event(CALENDAR_TODAY_EVENT))
            } else goTo(view, day)
          }}
        />
        {filters}
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Buscar transações"
          aria-keyshortcuts="/"
          onClick={onSearch}
        >
          <Search />
        </Button>
        <ViewMenu view={view} prefs={prefs} onView={(next) => goTo(next, date)} onPrefs={onPrefs} />
        <Button
          size="icon-lg"
          aria-label="Nova transação"
          title="Nova transação"
          aria-keyshortcuts="N"
          onClick={() => openNew()}
        >
          <Plus />
        </Button>
      </div>
    </header>
  )
}
