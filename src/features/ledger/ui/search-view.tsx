'use client'

import { decisionAccountIds } from '@/features/ledger/core/account-filter'
import { EVERYTHING, loadedFrom } from '@/features/ledger/core/history'
import {
  AGENDA_PX,
  createDayLookup,
  FOUND_PX,
  type DayLookup,
} from '@/features/ledger/core/phone-calendar'
import { EMPTY_SEARCH_QUERY, matcherOf, searchRequestOf } from '@/features/ledger/core/search'
import { createTimeline, ledgerOf, type LedgerData } from '@/features/ledger/core/view'
import { ToolbarSearch } from '@cbrl/design'
import { useMemo, useState, type ComponentProps } from 'react'
import { CalendarProvider, type CalendarContextValue } from './calendar/context'
import { DayScroll } from './calendar/day-scroll'
import { DayList } from './calendar/phone/day-list'
import { PhoneSearchSkeleton } from './calendar/phone/phone-skeleton'
import { usePhone } from './calendar/phone/use-phone'
import { ScheduleList } from './calendar/schedule-list'
import { HistoryStatus } from './history-status'
import type { LedgerHistoryState } from './use-ledger-history'
import { useLedgerSearch } from './use-ledger-search'

/**
 * The search over the calendar, as in Apple's: the field on top and, under it,
 * the calendar's own list of days with what was found in the whole ledger, any
 * date and whatever the filters. The database answers (`useLedgerSearch`); what is on
 * screen that already matches shows meanwhile. It opens around today, with what
 * is to come after it. A typo that finds nothing is searched as the nearest word, and says so. Nothing typed = every transaction.
 */
export function SearchView({
  calendar,
  history,
  version,
  text,
  focusOnOpen,
  onText,
  onClose,
}: {
  /** The calendar under it. */
  calendar: CalendarContextValue
  /** The ledger loaded so far, on its way to all of it. */
  history: LedgerHistoryState
  /** Changes when the server sends the ledger again (a save, a sync): the search asks again. */
  version: unknown
  text: string
  /** Opened to type (a link brings its own text). */
  focusOnOpen: boolean
  onText: (text: string) => void
  onClose: () => void
}) {
  const phone = usePhone()
  const { today } = calendar
  const { data } = history
  const request = searchRequestOf({ ...EMPTY_SEARCH_QUERY, text })
  const { found, failed, retry } = useLedgerSearch(request, version)
  const source = useMemo(
    () => (found === null ? data : ledgerOf(found, data, today)),
    [found, data, today],
  )
  /** What was searched: the nearest words when nothing says the ones typed. */
  const said = request === '' ? '' : (found?.text ?? text)
  const lookup = useMemo(() => foundDays(source, said, today), [source, said, today])
  // The loaded months growing to the whole ledger answer a search too.
  const complete = loadedFrom(source, EVERYTHING)

  /** The day on top of the list; a new search opens on today again. */
  const [place, setPlace] = useState({ text, date: today })
  const date = place.text === text ? place.date : today

  const status = (
    <HistoryStatus
      failed={history.failed && (request === '' || failed)}
      onRetry={() => {
        history.retry()
        retry()
      }}
      label={request === '' ? 'Carregando as mais antigas…' : 'Buscando em todas as transações…'}
    />
  )

  const strip = () => {
    if (request === '') return null
    if (!complete) return <div className={LIST_STRIP}>{status}</div>
    if (said === text) return null
    return (
      <div className={LIST_STRIP}>
        <p role="status" className="min-w-0 py-1">
          Nada com “{text}”. Mostrando “{said}”.
        </p>
      </div>
    )
  }

  const list: Omit<ComponentProps<typeof DayScroll>, 'px' | 'end' | 'children'> = {
    lookup,
    centered: true,
    empty: request === '' ? undefined : `Nenhuma transação com “${text}”.`,
    older:
      request !== '' || complete ? null : (
        <div className="grid h-14 place-items-center">{status}</div>
      ),
    onPass: () => {},
    onDay: (day) => setPlace({ text, date: day }),
  }
  // Another list, placed again: another text, or its whole answer.
  const listKey = `${text}:${request !== '' && complete}`

  const field = (
    <>
      <h1 id="search-title" className="sr-only">
        Buscar transações
      </h1>
      <ToolbarSearch
        value={text}
        onSearch={onText}
        placeholder="Descrição, categoria ou valor"
        label="Buscar transações"
        clearLabel="Fechar busca"
        onClose={onClose}
        focusOnOpen={focusOnOpen}
      />
    </>
  )

  return (
    <CalendarProvider
      value={{
        ...calendar,
        data: source,
        date,
        marks: [],
        pending: !complete,
        detailed: request !== '',
        view: 'schedule',
      }}
    >
      {phone === null && <PhoneSearchSkeleton />}
      {phone === true ? (
        <section
          aria-labelledby="search-title"
          data-fills-viewport=""
          className="bg-background flex h-full flex-col"
        >
          {field}
          {strip()}
          <DayScroll key={listKey} {...list} px={request === '' ? AGENDA_PX : FOUND_PX} end={32}>
            {(cell) => <DayList cell={cell} listed={request === '' ? 'all' : 'found'} />}
          </DayScroll>
        </section>
      ) : (
        <section
          aria-labelledby="search-title"
          data-fills-viewport=""
          className="flex h-full flex-col max-md:hidden"
        >
          <header className="flex min-h-16 items-center px-4 py-2">{field}</header>
          <div className="bg-card border-border-subtle mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
            {strip()}
            <ScheduleList key={listKey} {...list} />
          </div>
        </section>
      )}
    </CalendarProvider>
  )
}

/** The line over the list: still searching, or which word was searched instead. */
const LIST_STRIP =
  'text-muted-foreground border-border-subtle flex min-h-11 shrink-0 items-center gap-2 border-b px-4 text-sm'

/** The days of `source` with what says `text`; `''` = all of them, as the calendar's list. */
function foundDays(source: LedgerData, text: string, today: string): DayLookup {
  const timeline = createTimeline(source)
  const ids = decisionAccountIds('', source.accounts)
  if (text === '') return createDayLookup({ data: source, timeline, ids, today, keep: null })
  const matches = matcherOf({ ...EMPTY_SEARCH_QUERY, text }, source)
  return createDayLookup({
    data: source,
    timeline,
    ids,
    today,
    keep: matches,
    balances: false,
  })
}
