import { describe, expect, it } from 'vitest'
import { makeEntry, makeOverride } from './fixtures'
import { amountFor, dayFor, landingsIn, occursIn } from './occurrence'

describe('occursIn', () => {
  it('none: only the start month', () => {
    const entry = makeEntry({ recurrence: 'none', startMonth: '2026-12' })
    expect(occursIn(entry, '2026-11')).toBe(false)
    expect(occursIn(entry, '2026-12')).toBe(true)
    expect(occursIn(entry, '2027-01')).toBe(false)
  })

  it('monthly: every month from the start, open-ended', () => {
    const entry = makeEntry({ startMonth: '2026-09' })
    expect(occursIn(entry, '2026-08')).toBe(false)
    expect(occursIn(entry, '2026-09')).toBe(true)
    expect(occursIn(entry, '2030-01')).toBe(true)
  })

  it('monthly: stops after end_month (inclusive)', () => {
    const entry = makeEntry({ startMonth: '2026-09', endMonth: '2026-11' })
    expect(occursIn(entry, '2026-11')).toBe(true)
    expect(occursIn(entry, '2026-12')).toBe(false)
  })

  it('yearly: every 12 months, bounded by end_month', () => {
    const entry = makeEntry({ recurrence: 'yearly', startMonth: '2026-12', endMonth: '2028-12' })
    expect(occursIn(entry, '2026-12')).toBe(true)
    expect(occursIn(entry, '2027-06')).toBe(false)
    expect(occursIn(entry, '2027-12')).toBe(true)
    expect(occursIn(entry, '2028-12')).toBe(true)
    expect(occursIn(entry, '2029-12')).toBe(false)
  })
})

describe('amountFor / dayFor', () => {
  const entry = makeEntry()
  const overrides = [
    makeOverride({ month: '2026-10', amountCents: -31000 }),
    makeOverride({ month: '2026-11', day: 3 }),
    makeOverride({ entryId: 'other', month: '2026-12', amountCents: 1 }),
  ]

  it('use the entry by default and the override when set', () => {
    expect(amountFor(entry, overrides, '2026-09')).toBe(-26000)
    expect(amountFor(entry, overrides, '2026-10')).toBe(-31000)
    expect(amountFor(entry, overrides, '2026-11')).toBe(-26000)
    expect(dayFor(entry, overrides, '2026-10')).toBe(15)
    expect(dayFor(entry, overrides, '2026-11')).toBe(3)
  })

  it("ignore other entries' overrides", () => {
    expect(amountFor(entry, overrides, '2026-12')).toBe(-26000)
  })
})

describe('landingsIn', () => {
  it('lands a plain occurrence with the override applied', () => {
    const entry = makeEntry()
    const overrides = [makeOverride({ month: '2026-10', amountCents: 30000, day: 2 })]
    expect(landingsIn(entry, overrides, '2026-10')).toEqual([
      { entry, month: '2026-10', competence: '2026-10', day: 2, amountCents: 30000 },
    ])
    expect(landingsIn(entry, overrides, '2026-08')).toEqual([])
  })

  it('clamps the day to the month length (February)', () => {
    const entry = makeEntry({ day: 31 })
    expect(landingsIn(entry, [], '2027-02')[0]?.day).toBe(28)
    expect(landingsIn(entry, [], '2028-02')[0]?.day).toBe(29)
    expect(landingsIn(entry, [], '2027-03')[0]?.day).toBe(31)
  })

  it('skips an occurrence marked skipped', () => {
    const entry = makeEntry()
    const overrides = [makeOverride({ month: '2026-10', skipped: true })]
    expect(landingsIn(entry, overrides, '2026-10')).toEqual([])
    expect(landingsIn(entry, overrides, '2026-11')).toHaveLength(1)
  })
})
