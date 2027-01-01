import { describe, expect, it } from 'vitest'
import { makeEntry, makeOverride } from './fixtures'
import { landingsIn } from './occurrence'
import {
  applyScopedEdit,
  resignAmount,
  resignForKind,
  shiftStart,
  type SeriesState,
} from './scoped-edit'

function ids() {
  let n = 0
  return () => `new-${++n}`
}

const monthly = makeEntry({ amountCents: 1000, day: 10, startMonth: '2026-09' })
const overrides = [
  makeOverride({ month: '2026-10', amountCents: 1500 }),
  makeOverride({ month: '2026-12', day: 3 }),
  makeOverride({ month: '2027-01', skipped: true }),
  makeOverride({ entryId: 'other', month: '2026-12', amountCents: 9 }),
]
const state: SeriesState = { entry: monthly, overrides }

describe('applyScopedEdit: one', () => {
  it('creates an override for just that month', () => {
    const result = applyScopedEdit(
      state,
      { month: '2026-11', patch: { amountCents: 2000 }, scope: 'one' },
      ids(),
    )
    expect(result.entries).toEqual([monthly])
    expect(result.overrides).toContainEqual(makeOverride({ month: '2026-11', amountCents: 2000 }))
    expect(result.overrides).toHaveLength(4)
  })

  it('merges into an existing override', () => {
    const result = applyScopedEdit(
      state,
      { month: '2026-12', patch: { amountCents: 2000 }, scope: 'one' },
      ids(),
    )
    expect(result.overrides.filter((o) => o.month === '2026-12')).toEqual([
      makeOverride({ month: '2026-12', amountCents: 2000, day: 3 }),
    ])
    const moved = applyScopedEdit(
      state,
      { month: '2026-10', patch: { day: 4 }, scope: 'one' },
      ids(),
    )
    expect(moved.overrides.filter((o) => o.month === '2026-10')).toEqual([
      makeOverride({ month: '2026-10', amountCents: 1500, day: 4 }),
    ])
  })
})

describe('applyScopedEdit: all', () => {
  it('edits the entry and clears the patched field from every override', () => {
    const result = applyScopedEdit(
      state,
      { month: '2026-11', patch: { amountCents: 2000 }, scope: 'all' },
      ids(),
    )
    expect(result.entries).toEqual([{ ...monthly, amountCents: 2000 }])
    expect(result.overrides).toEqual([
      makeOverride({ month: '2026-12', day: 3 }),
      makeOverride({ month: '2027-01', skipped: true }),
    ])
  })

  it('keeps fields that were not patched', () => {
    const result = applyScopedEdit(
      state,
      { month: '2026-11', patch: { day: 20 }, scope: 'all' },
      ids(),
    )
    expect(result.entries[0]).toMatchObject({ amountCents: 1000, day: 20 })
    expect(result.overrides.map((o) => o.month)).toEqual(['2026-10', '2027-01'])
  })
})

describe('shiftStart', () => {
  it('moves the start by the months the occurrence moved, keeping the end', () => {
    const sub = makeEntry({ startMonth: '2027-01', endMonth: '2030-12' })
    expect(shiftStart(sub, '2027-01', '2026-12')).toMatchObject({
      startMonth: '2026-12',
      endMonth: '2030-12',
    })
    expect(shiftStart(sub, '2027-03', '2027-05').startMonth).toBe('2027-03')
    expect(shiftStart(sub, '2027-03', '2027-03')).toEqual(sub)
  })
})

describe('applyScopedEdit: future', () => {
  it('edits the entry itself when the month is the series start', () => {
    const result = applyScopedEdit(
      state,
      { month: '2026-09', patch: { amountCents: 2000 }, scope: 'future' },
      ids(),
    )
    expect(result.entries).toEqual([{ ...monthly, amountCents: 2000 }])
    // The new amount wins over the old per-month amount; other overrides stay.
    expect(result.overrides).toEqual([
      makeOverride({ month: '2026-12', day: 3 }),
      makeOverride({ month: '2027-01', skipped: true }),
    ])
  })

  it('moves an occurrence whose month has its own day (a drag on the calendar)', () => {
    const result = applyScopedEdit(
      state,
      { month: '2026-12', patch: { day: 20 }, scope: 'future' },
      ids(),
    )
    const after = result.entries[1]
    const own = result.overrides.filter((o) => o.entryId === after?.id)
    expect(after?.day).toBe(20)
    expect(own).toEqual([makeOverride({ entryId: 'new-1', month: '2027-01', skipped: true })])
    if (after === undefined) throw new Error('no new series')
    expect(landingsIn(after, own, '2026-12').map((l) => l.day)).toEqual([20])
  })

  it('splits a monthly series: old ends the month before, new starts with the patch', () => {
    const bounded = { ...monthly, endMonth: '2027-06' }
    const result = applyScopedEdit(
      { entry: bounded, overrides },
      { month: '2026-12', patch: { amountCents: 2000 }, scope: 'future' },
      ids(),
    )
    expect(result.entries).toEqual([
      { ...bounded, endMonth: '2026-11' },
      { ...bounded, id: 'new-1', startMonth: '2026-12', amountCents: 2000 },
    ])
    expect(result.overrides).toEqual([
      makeOverride({ month: '2026-10', amountCents: 1500 }),
      makeOverride({ entryId: 'new-1', month: '2026-12', day: 3 }),
      makeOverride({ entryId: 'new-1', month: '2027-01', skipped: true }),
    ])
  })

  it('splits a yearly series', () => {
    const yearly = makeEntry({ recurrence: 'yearly', startMonth: '2026-12', amountCents: 780000 })
    const result = applyScopedEdit(
      { entry: yearly, overrides: [] },
      { month: '2028-12', patch: { day: 18 }, scope: 'future' },
      ids(),
    )
    expect(result.entries.map((e) => [e.id, e.startMonth, e.endMonth, e.day])).toEqual([
      ['e1', '2026-12', '2028-11', 15],
      ['new-1', '2028-12', null, 18],
    ])
  })
})

describe('applyScopedEdit: guards', () => {
  it('rejects a month that is not an occurrence', () => {
    expect(() =>
      applyScopedEdit(state, { month: '2026-08', patch: { day: 1 }, scope: 'one' }, ids()),
    ).toThrow(RangeError)
    const yearly = makeEntry({ recurrence: 'yearly', startMonth: '2026-12' })
    expect(() =>
      applyScopedEdit(
        { entry: yearly, overrides: [] },
        { month: '2027-06', patch: { day: 1 }, scope: 'future' },
        ids(),
      ),
    ).toThrow('no occurrence')
  })
})

describe('resignForKind', () => {
  const refund = makeEntry({ amountCents: 5000 })
  const state: SeriesState = {
    entry: refund,
    overrides: [
      makeOverride({ month: '2026-10', amountCents: 7000 }),
      makeOverride({ month: '2026-11' }),
    ],
  }

  it('flips amounts only when the natural direction flips, and makes transfers negative', () => {
    expect(resignAmount('expense', 'income', -100)).toBe(100)
    expect(resignAmount('income', 'expense', 100)).toBe(-100)
    expect(resignAmount('expense', 'expense', 100)).toBe(100)
    expect(resignAmount('income', 'transfer', 100)).toBe(-100)
    expect(resignAmount('transfer', 'expense', -100)).toBe(-100)
  })

  it('re-signs the entry and its override amounts, or keeps the same state', () => {
    expect(resignForKind(state, 'expense')).toBe(state)
    const income = resignForKind(state, 'income')
    expect(income.entry.amountCents).toBe(-5000)
    expect(income.overrides.map((o) => o.amountCents)).toEqual([-7000, null])
    const transfer = resignForKind(state, 'transfer')
    expect(transfer.entry.amountCents).toBe(-5000)
    expect(transfer.overrides.map((o) => o.amountCents)).toEqual([-7000, null])
  })
})
