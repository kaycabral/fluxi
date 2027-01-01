import { describe, expect, it } from 'vitest'
import { makeEntry } from './fixtures'
import { byHour, byMoment, knownInstant, momentText, sharedHours } from './moment'
import type { Landing } from './occurrence'

describe('knownInstant', () => {
  it('reads the instant of the bank', () => {
    expect(knownInstant('2026-12-05T17:32:10+00:00')).toBe('2026-12-05T17:32:10.000Z')
  })

  it('takes midnight for a day without a time', () => {
    expect(knownInstant('2026-12-05T00:00:00Z')).toBeNull()
    expect(knownInstant('2026-12-05T03:00:00+00:00')).toBeNull()
    // 23:59 in Brasília: the end of the day, as some banks fill it in.
    expect(knownInstant('2026-12-06T02:59:59+00:00')).toBeNull()
    expect(knownInstant('nope')).toBeNull()
    expect(knownInstant(null)).toBeNull()
  })
})

describe('on the user’s clock', () => {
  const [manaus, brasilia] = ['America/Manaus', 'America/Sao_Paulo']
  // 00:30 in Brasília, still the day before in Manaus.
  const pastMidnight = '2026-12-05T03:30:00.000Z'
  const at = (occurredAt: string | null): Landing => ({
    entry: { ...makeEntry(), occurredAt },
    month: '2026-12',
    competence: '2026-12',
    day: 5,
    amountCents: -1,
  })

  it('tells the time where the user is, and the day when the clock says another', () => {
    const lunch = '2026-12-05T16:32:10.000Z'
    expect(momentText(lunch, brasilia, '2026-12-05')).toBe('13:32')
    expect(momentText(lunch, manaus, '2026-12-05')).toBe('12:32')
    expect(momentText(pastMidnight, brasilia, '2026-12-05')).toBe('00:30')
    expect(momentText(pastMidnight, manaus, '2026-12-05')).toBe('23:30 do dia 4')
    expect(momentText(null, manaus, '2026-12-05')).toBeNull()
  })

  it('places a day by those hours', () => {
    const day = [at('2026-12-05T15:10:00.000Z'), at('2026-12-05T17:10:00.000Z'), at(pastMidnight)]
    const { untimed, hours } = byHour([...day, at(null)], manaus)
    expect(hours.map((h) => [h.hour, h.landings.length])).toEqual([
      [11, 1],
      [12, 0],
      [13, 1],
    ])
    // The bank's day wins over the clock: it stays on the 5th, with no hour.
    expect(untimed).toHaveLength(2)
    expect(sharedHours([day, []], manaus)).toEqual([11, 12, 13])
    expect(sharedHours([day], brasilia)[0]).toBe(0)
    expect(sharedHours([[]], manaus)).toEqual([])
  })
})

describe('byMoment', () => {
  it('puts what has no time first, then the rest as it happened', () => {
    const at = (
      id: string,
      occurredAt: string | null,
      bankOrder: number | null = null,
    ): Landing => ({
      entry: { ...makeEntry({ id }), occurredAt, bankOrder },
      month: '2026-12',
      competence: '2026-12',
      day: 5,
      amountCents: -1,
    })
    const [noon, night] = ['2026-12-05T15:00:00.000Z', '2026-12-05T23:00:00.000Z']
    const landings = [at('d', night), at('c', noon, 2), at('a', null), at('b', noon, 1)]
    expect(landings.sort(byMoment).map((l) => l.entry.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(byMoment(at('x', noon), at('y', noon))).toBe(0)
  })
})
