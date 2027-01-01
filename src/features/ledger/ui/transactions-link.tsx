import { searchUrlParams } from '@/features/ledger/core/calendar-url'
import { VIEW_SLUGS, type CalendarViewMode } from '@/features/ledger/core/calendar-views'
import { calendarFilterParams, type SearchQuery } from '@/features/ledger/core/search'
import type { Route } from 'next'
import Link from 'next/link'
import type { ComponentProps } from 'react'

/** Where "Transações" lives. */
export const TRANSACTIONS_PATH = '/transacoes' satisfies Route

/** `/transacoes?modo=…&data=…&banco=…`; no `data` means today; `filters` from `calendarFilterParams`. */
export function calendarHref(view: CalendarViewMode, date: string | null, filters: string) {
  const params = new URLSearchParams({ modo: VIEW_SLUGS[view] })
  if (date !== null) params.set('data', date)
  const rest = filters === '' ? '' : `&${filters}`
  return `${TRANSACTIONS_PATH}?${params.toString()}${rest}` as const
}

/**
 * "Transações" on what `query` asks: the search for its text or, without one,
 * the list under its filters, from the day its period starts.
 */
export function transactionsHref(query: SearchQuery): Route {
  if (query.text !== '') return `${TRANSACTIONS_PATH}?${searchUrlParams('', query.text)}`
  return calendarHref(
    'schedule',
    query.from === '' ? null : query.from,
    calendarFilterParams(query),
  )
}

/** A link that opens "Transações" on what matches `query`. */
export function TransactionsLink({
  query,
  ...props
}: { query: SearchQuery } & Omit<ComponentProps<typeof Link>, 'href'>) {
  return <Link href={transactionsHref(query)} {...props} />
}
