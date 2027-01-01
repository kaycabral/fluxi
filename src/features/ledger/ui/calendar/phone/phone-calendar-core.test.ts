import {
  AGENDA_PX,
  agendaDays,
  columnDayHeading,
  createDayLookup,
  dayAt,
  dayFrom,
  daysBetween,
  dayToOpen,
  dayTotals,
  MONTH_NAME_PX,
  monthRuler,
  phoneLevel,
  phoneYears,
  shortAmount,
  shortDayHeading,
  todayStep,
} from '@/features/ledger/core/phone-calendar'
import { createTimeline } from '@/features/ledger/core/view'
import { sampleData, windowOf } from '@/features/ledger/ui/test-fixtures'
import { describe, expect, it } from 'vitest'

const TODAY = '2026-12-15'

describe('monthRuler', () => {
  const ruler = monthRuler(2026, 2027, 50)

  it('stacks every month: its name, then its weeks', () => {
    expect(ruler.months).toHaveLength(24)
    expect(ruler.topOf('2026-01')).toBe(MONTH_NAME_PX)
    // January 2026 has 5 weeks.
    expect(ruler.topOf('2026-02')).toBe(2 * MONTH_NAME_PX + 5 * 50)
  })

  it('says which month is on top', () => {
    const top = ruler.topOf('2026-12')
    expect(ruler.at(top)).toBe('2026-12')
    expect(ruler.at(top + 60)).toBe('2026-12')
    expect(ruler.at(top - 60)).toBe('2026-11')
    expect(ruler.at(-500)).toBe('2026-01')
    expect(ruler.topOf('1999-01')).toBe(0)
    expect(ruler.at(ruler.height + 500)).toBe('2027-12')
  })
})

describe('phone calendar dates', () => {
  it('puts every day view on the same level', () => {
    expect(phoneLevel('year')).toBe('year')
    expect(phoneLevel('month')).toBe('month')
    for (const view of ['day', 'week', 'four_days', 'schedule'] as const) {
      expect(phoneLevel(view)).toBe('day')
    }
  })

  it('reaches five years each way, and as far as the ledger or the URL go', () => {
    expect(phoneYears([], TODAY)).toEqual({ from: 2021, to: 2031 })
    expect(phoneYears(['2015-03', '2040-01-01'], TODAY)).toEqual({ from: 2015, to: 2040 })
  })

  it('opens this month on today, any other on the 1st', () => {
    expect(dayToOpen('2026-12', TODAY)).toBe(TODAY)
    expect(dayToOpen('2027-01', TODAY)).toBe('2027-01-01')
  })

  it('counts days across months, years and leap days', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(daysBetween('2028-03-01', '2028-02-28')).toBe(-2)
  })
})

describe('todayStep', () => {
  it.each([
    ['year', '2027-03-01', false, 'back'],
    ['year', '2026-03-01', false, 'month'],
    ['month', '2027-01-01', false, 'back'],
    ['month', '2026-12-05', false, 'day'],
    ['month', '2026-12-05', true, 'back'],
    ['month', TODAY, true, 'day'],
    ['day', TODAY, false, 'back'],
  ] as const)('%s at %s (picks %s) → %s', (level, date, picks, step) => {
    expect(todayStep(level, date, TODAY, picks)).toBe(step)
  })
})

describe('columnDayHeading', () => {
  it('tells the weekday and the day only', () => {
    expect(columnDayHeading('2027-01-21')).toBe('Qui, 21')
  })
})

describe('shortDayHeading', () => {
  it.each([
    [TODAY, 'Terça, 15 de dez.'],
    ['2026-12-25', 'Sexta, 25 de dez.'],
    ['2027-01-02', 'Sábado, 2 de jan. de 2027'],
  ])('%s reads %s', (date, text) => {
    expect(shortDayHeading(date, TODAY)).toBe(text)
  })
})

describe('shortAmount', () => {
  it.each([
    [-4290, '43'],
    [185000, '1.850'],
    [-1234500, '12 mil'],
    [123456700, '1,2 mi'],
  ])('%i cents reads %s', (cents, text) => {
    expect(shortAmount(cents)).toBe(text)
  })
})

describe('createDayLookup', () => {
  const data = sampleData()
  const base = { data, timeline: createTimeline(data), ids: null, today: TODAY }

  it('projects a month once', () => {
    const lookup = createDayLookup({ ...base, keep: null })
    expect(lookup('2026-12').size).toBe(31)
    expect(lookup('2026-12')).toBe(lookup('2026-12'))
  })

  it('narrows what a day lists, never its balance', () => {
    const all = createDayLookup({ ...base, keep: null })('2026-12')
    const none = createDayLookup({ ...base, keep: () => false })('2026-12')
    expect([...all.values()].some((cell) => cell.landings.length > 0)).toBe(true)
    expect([...none.values()].every((cell) => cell.landings.length === 0)).toBe(true)
    expect(none.get('2026-12-31')?.endBalanceCents).toBe(all.get('2026-12-31')?.endBalanceCents)
  })

  it('has no days for a month not read yet, but knows the balance it starts from', () => {
    const [entry] = data.entries
    if (entry === undefined) throw new Error('fixture without entries')
    const old = {
      ...entry,
      id: 'old',
      recurrence: 'none' as const,
      startMonth: '2026-10',
      endMonth: null,
      day: 5,
    }
    const windowed = windowOf({ ...data, entries: [old], overrides: [], payments: [] }, '2026-12')
    const lookup = createDayLookup({
      ...base,
      data: windowed,
      timeline: createTimeline(windowed),
      keep: null,
    })
    expect(lookup('2026-11').size).toBe(0)
    expect(lookup('2026-12').get('2026-12-01')?.endBalanceCents).toEqual(expect.any(Number))
  })

  it('sums the day without its transfers', () => {
    const landings = [...createDayLookup({ ...base, keep: null })('2026-12').values()].flatMap(
      (cell) => cell.landings,
    )
    const money = landings.filter((l) => l.entry.kind !== 'transfer')
    const { inCents, outCents } = dayTotals(landings)
    expect(inCents + outCents).toBe(money.reduce((sum, l) => sum + l.amountCents, 0))
    expect(outCents).toBeLessThan(0)
  })
})

describe('agendaDays', () => {
  const { heading, row, gap } = AGENDA_PX
  const data = sampleData()
  const timeline = createTimeline(data)
  const lookup = createDayLookup({ data, timeline, ids: null, today: TODAY, keep: null })

  it('places only the days that have something, one under the other', () => {
    const { days, height } = agendaDays(lookup, '2026-11', '2026-12')
    expect(days.length).toBeGreaterThan(1)
    expect(days.every((day) => day.cell.landings.length > 0)).toBe(true)
    let top = 0
    for (const day of days) {
      expect(day.top).toBe(top)
      top += heading + day.cell.landings.length * row + gap
    }
    expect(height).toBe(top)
  })

  it('goes on for as long as asked while something repeats with no end', () => {
    const { days, height } = agendaDays(lookup, '2026-12', '2026-12', { room: 20_000 })
    expect(height).toBeGreaterThanOrEqual(20_000)
    expect(days.map((day) => day.cell.date)).toEqual(
      days.map((day) => day.cell.date).toSorted((a, b) => a.localeCompare(b)),
    )
  })

  it('stops where nothing repeats, however much room there is', () => {
    const once = createDayLookup({
      data,
      timeline,
      ids: null,
      today: TODAY,
      keep: ({ entry }) => entry.recurrence === 'none',
    })
    const bounded = agendaDays(once, '2026-11', '2026-12')
    expect(agendaDays(once, '2026-11', '2026-12', { room: 20_000 })).toEqual(bounded)
  })

  it('finds a day by date and by scroll, the nearest when there is none', () => {
    const { days } = agendaDays(lookup, '2026-11', '2026-12')
    expect(dayFrom(days, '2000-01-01')).toBe(days[0])
    expect(dayFrom(days, '2099-01-01')).toBe(days.at(-1))
    expect(dayAt(days, -50)).toBe(days[0])
    expect(dayAt(days, (days[1]?.top ?? 0) + 1)).toBe(days[1])
    expect(dayFrom([], TODAY)).toBeUndefined()
  })
})
