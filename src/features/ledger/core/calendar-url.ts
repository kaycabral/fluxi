import { viewFromSlug, type CalendarViewMode } from './calendar-views'
import { isoDaySchema, monthSchema } from './schemas'
import { EMPTY_SEARCH_QUERY, parseSearchParams, type SearchQuery } from './search'

/** What the calendar's URL says: the view, the day it shows and the filters. */
export type CalendarUrl = { view: CalendarViewMode; date: string; query: SearchQuery }

/** `?data=`, else the 1st of an old `?mes=` link, else today. */
function dateOf(params: URLSearchParams, today: string): string {
  const date = isoDaySchema.safeParse(params.get('data'))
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
      when: '',
    },
  }
}
