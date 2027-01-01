import { describe, expect, it } from 'vitest'
import { makeEntry, makeOverride } from './fixtures'
import { landingsIn } from './occurrence'
import {
  goneByAfter,
  isOver,
  lastSettled,
  nextAfter,
  withoutMonths,
  type Settled,
} from './repeat-change'

const TODAY = '2026-12-28'
const monthly = makeEntry({ startMonth: '2026-10', day: 31 })
const yearly = makeEntry({ startMonth: '2026-01', day: 10, recurrence: 'yearly' })

describe('when a series lands', () => {
  it('is next on the first date still ahead, clamped to the month', () => {
    expect(nextAfter(monthly, '2027-01-31')).toBe('2027-02-28')
    expect(nextAfter(monthly, TODAY)).toBe('2026-12-31')
    expect(nextAfter(yearly, TODAY)).toBe('2027-01-10')
    expect(nextAfter({ ...monthly, startMonth: '2027-05' }, TODAY)).toBe('2027-05-31')
    expect(nextAfter({ ...monthly, endMonth: '2026-11' }, TODAY)).toBeNull()
  })

  it('is over once its last date came', () => {
    expect(isOver(monthly, TODAY)).toBe(false)
    expect(isOver({ ...monthly, endMonth: '2026-12' }, TODAY)).toBe(false)
    expect(isOver({ ...monthly, endMonth: '2026-12' }, '2026-12-31')).toBe(true)
  })

  it('went by in the months between', () => {
    expect(goneByAfter({ ...monthly, day: 5 }, '2026-10', TODAY)).toEqual(['2026-11', '2026-12'])
    expect(goneByAfter(yearly, '2026-01', TODAY)).toEqual([])
    const out = withoutMonths('e1', ['2026-11'])
    expect(out).toMatchObject([{ entryId: 'e1', month: '2026-11', deleted: true }])
    expect(landingsIn({ ...monthly, id: 'e1' }, out, '2026-11')).toEqual([])
  })
})

describe('lastSettled', () => {
  const by = (patch: Partial<Settled> = {}, day = 5) =>
    lastSettled({ ...monthly, day }, [makeOverride({ month: '2026-12', skipped: true })], {
      today: TODAY,
      connected: false,
      charges: [],
      paid: [],
      ...patch,
    })

  it('is the last date that came, on an account without a bank', () => {
    expect(by()).toBe('2026-11')
    expect(by({ today: '2026-10-04' })).toBeNull()
    expect(by({ paid: ['2027-01'] })).toBe('2027-01')
  })

  it('is what the bank charged, on a connected one', () => {
    expect(by({ connected: true, charges: ['2026-10-06'] })).toBe('2026-10')
    // Due on the 31st, charged on the 2nd: still the month before.
    expect(by({ connected: true, charges: ['2026-12-02'] }, 31)).toBe('2026-11')
    // Nothing linked: what is still only expected did not happen.
    expect(by({ connected: true, today: '2026-11-08' })).toBe('2026-10')
  })
})
