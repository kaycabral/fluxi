import { viewFromSlug, type CalendarViewMode } from './calendar-views'
import { isoDaySchema, monthSchema } from './schemas'
import { EMPTY_SEARCH_QUERY, parseSearchParams, SEARCH_PARAMS, type SearchQuery } from './search'

/** What the calendar's URL says: the view, the day it shows and the filters. */
export type CalendarUrl = { view: CalendarViewMode; date: string; query: SearchQuery }

/** `?data=`, else the start of an old link's period (`?de=`, `?mes=`), else today. */
function dateOf(params: URLSearchParams, today: string): string {
  const date = isoDaySchema.safeParse(params.get('data') ?? params.get(SEARCH_PARAMS.from))
  if (date.success) return date.data
  const month = monthSchema.safeParse(params.get('mes'))
  return month.success ? `${month.data}-01` : today
}

/**
 * `?modo=` picks the view (else `lastView`), `?data=` the day (old `?mes=`
 * links still work, else `today`), the other params are the filters of
 * `/transacoes` minus text, order and period (the calendar picks the dates).
 */
export function parseCalendarUrl(
  search: string,
  { today, lastView }: { today: string; lastView: CalendarViewMode },
): CalendarUrl {
  const params = new URLSearchParams(search)
  return {
    view: viewFromSlug(params.get('modo') ?? '') ?? lastView,
    date: dateOf(params, today),
    query: {
      ...parseSearchParams(params),
      text: '',
      sort: EMPTY_SEARCH_QUERY.sort,
      from: '',
      to: '',
    },
  }
}

/** Of the search and of the list it replaced: never the calendar's. */
const SEARCH_ONLY_PARAMS = [
  SEARCH_PARAMS.text,
  SEARCH_PARAMS.from,
  SEARCH_PARAMS.to,
  SEARCH_PARAMS.sort,
  'periodo',
]

/** What is searched for over the calendar (`''` = nothing yet); null = no search is open. */
export function searchTextOf(search: string): string | null {
  return new URLSearchParams(search).get(SEARCH_PARAMS.text)
}

/** The URL params of a search for `text` opened over the calendar at `search`, which they keep. */
export function searchUrlParams(search: string, text: string): string {
  const params = new URLSearchParams(search)
  // Even empty: it is what says a search is open.
  params.set(SEARCH_PARAMS.text, text)
  return params.toString()
}

/** The URL params of the calendar behind a search: the same place and filters. */
export function closedSearchParams(search: string): string {
  const params = new URLSearchParams(search)
  for (const key of SEARCH_ONLY_PARAMS) params.delete(key)
  return params.toString()
}
