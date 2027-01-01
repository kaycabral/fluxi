import { describe, expect, it } from 'vitest'
import { makeEntry, makeOverride } from './fixtures'
import { isHollow, monthsBefore, repeatMarkOf } from './series'

describe('repeatMarkOf', () => {
  const series = {
    tv: { ...makeEntry(), subscription: true },
    rent: { ...makeEntry({ endMonth: '2026-10' }), subscription: false },
  }
  const once = (seriesId: string | null) => makeEntry({ recurrence: 'none', seriesId })

  it('marks a planned one by its own rule, the bank’s by its series', () => {
    expect(repeatMarkOf(makeEntry({ subscription: true }), series)).toBe('subscription')
    expect(repeatMarkOf(makeEntry({ recurrence: 'yearly' }), series)).toBe('repeats')
    expect(repeatMarkOf(once('tv'), series)).toBe('subscription')
    expect(repeatMarkOf(once('rent'), series)).toBe('repeats')
  })

  it('marks nothing that happens once, nor one whose series was deleted', () => {
    expect(repeatMarkOf(once(null), series)).toBeNull()
    expect(repeatMarkOf(once('gone'), series)).toBeNull()
  })
})

describe('isHollow', () => {
  const deleted = (month: string) => makeOverride({ month, deleted: true, skipped: true })

  it('is an ended series with every month deleted', () => {
    const entry = makeEntry({ startMonth: '2026-11', endMonth: '2026-12' })
    expect(isHollow(entry, [deleted('2026-11'), deleted('2026-12')])).toBe(true)
    expect(isHollow(entry, [deleted('2026-11')])).toBe(false)
    expect(isHollow({ ...entry, endMonth: null }, [])).toBe(false)
  })
})

describe('monthsBefore', () => {
  it('is what a series gains by starting earlier', () => {
    expect(monthsBefore({ startMonth: '2027-01' }, '2026-11')).toEqual(['2026-11', '2026-12'])
    expect(monthsBefore({ startMonth: '2026-11' }, '2026-11')).toEqual([])
  })
})
