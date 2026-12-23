import { describe, expect, it } from 'vitest'
import { parseCalendarUrl } from './calendar-url'
import { EMPTY_SEARCH_QUERY } from './search'

const context = { today: '2026-12-15', lastView: 'year' } as const

describe('parseCalendarUrl', () => {
  it('reads the view, the date and the filters, without text, order or period', () => {
    expect(
      parseCalendarUrl(
        'modo=semana&data=2027-02-27&conta=abc&q=luz&ordem=desc&de=2026-01-01',
        context,
      ),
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
    expect(parseCalendarUrl('data=ontem&modo=x', context)).toMatchObject({
      view: 'year',
      date: '2026-12-15',
    })
    expect(parseCalendarUrl('', context).query).toEqual(EMPTY_SEARCH_QUERY)
  })
})
