import { describe, expect, it } from 'vitest'
import { closedSearchParams, parseCalendarUrl, searchTextOf, searchUrlParams } from './calendar-url'
import { EMPTY_SEARCH_QUERY } from './search'

const context = { today: '2026-12-15', lastView: 'year' } as const

describe('parseCalendarUrl', () => {
  it('reads the view, the date and the filters, without text, order or period', () => {
    expect(
      parseCalendarUrl('modo=semana&data=2027-02-27&conta=abc&q=luz&de=2026-01-01', context),
    ).toEqual({
      view: 'week',
      date: '2027-02-27',
      query: { ...EMPTY_SEARCH_QUERY, accounts: ['abc'] },
    })
  })

  it('falls back to old month links, then today, in the last view used', () => {
    expect(parseCalendarUrl('mes=2027-02', context)).toMatchObject({
      view: 'year',
      date: '2027-02-01',
    })
    // A link to a period, from when it was a list.
    expect(parseCalendarUrl('de=2026-03-01&ate=2026-03-31', context).date).toBe('2026-03-01')
    expect(parseCalendarUrl('data=ontem&modo=x', context)).toMatchObject({
      view: 'year',
      date: '2026-12-15',
    })
    expect(parseCalendarUrl('', context).query).toEqual(EMPTY_SEARCH_QUERY)
  })
})

describe('the search over the calendar', () => {
  it('is open even with nothing typed, and only then', () => {
    expect(searchTextOf('modo=mes&data=2026-12-01&tipo=expense')).toBeNull()
    expect(searchTextOf('de=2026-01-01&periodo=tudo')).toBeNull()
    expect(searchTextOf('q=')).toBe('')
    expect(searchTextOf('modo=mes&q=luz')).toBe('luz')
  })

  it('keeps where the calendar is and its filters, to go back to', () => {
    const search = 'modo=semana&data=2027-02-27&tipo=expense'
    const typed = searchUrlParams(searchUrlParams(search, ''), 'luz')
    expect(typed).toBe(`${search}&q=luz`)
    expect(closedSearchParams(typed)).toBe(search)
    expect(closedSearchParams('q=luz&de=2026-01-01&ordem=asc&periodo=tudo')).toBe('')
  })
})
