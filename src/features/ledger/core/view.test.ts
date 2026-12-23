import { describe, expect, it } from 'vitest'
import { makeEntry, makeOverride, makePart } from './fixtures'
import { landingsIn } from './occurrence'
import type { Account } from './types'
import { createTimeline, narrowToAccounts, projectSpan, targetFor, type LedgerData } from './view'

describe('targetFor', () => {
  it('takes only the parts and overrides of the landing entry', () => {
    const entry = makeEntry({ id: 'luz', recurrence: 'monthly', startMonth: '2026-12' })
    const parts = [makePart({ id: 'p1', entryId: 'luz' }), makePart({ id: 'p2', entryId: 'other' })]
    const overrides = [
      makeOverride({ entryId: 'luz', month: '2027-01', amountCents: 300 }),
      makeOverride({ entryId: 'other', month: '2027-01', amountCents: 9 }),
    ]
    const [landing] = landingsIn(entry, [], [], '2027-01')
    if (landing === undefined) throw new Error('no landing')
    const target = targetFor({ parts, overrides }, landing)
    expect(target.month).toBe('2027-01')
    expect(target.parts.map((p) => p.id)).toEqual(['p1'])
    expect(target.overrides).toEqual([overrides[0]])
  })
})

const makeAccount = (id: string, openingBalanceCents: number, archived = false): Account => ({
  id,
  bankId: 'bank',
  name: id,
  type: 'checking',
  openingBalanceCents,
  archived,
})

describe('createTimeline', () => {
  const data: LedgerData = {
    banks: [],
    accounts: [makeAccount('cc', 1000), makeAccount('poup', 50), makeAccount('old', 9, true)],
    categories: [],
    budgetGroups: [],
    entries: [
      makeEntry({ id: 'luz', accountId: 'cc', recurrence: 'monthly', startMonth: '2026-10' }),
      makeEntry({ id: 'x', accountId: 'cc', recurrence: 'none', startMonth: '2027-01' }),
      makeEntry({ id: 'arch', accountId: 'old', recurrence: 'monthly', startMonth: '2026-10' }),
    ],
    parts: [
      makePart({ id: 'p1', entryId: 'luz', bps: 5000 }),
      makePart({ id: 'p2', entryId: 'luz', bps: 5000, nextMonth: true }),
    ],
    overrides: [makeOverride({ entryId: 'luz', month: '2026-11', amountCents: -777 })],
    payments: [],
    feed: { connectedAccountIds: [], today: '2026-12-15' },
  }

  it('gives the same months as projecting from scratch, whatever the order asked', () => {
    const timeline = createTimeline(data)
    for (const [from, to] of [
      ['2026-12', '2026-12'],
      ['2027-01', '2027-06'],
      ['2026-11', '2026-12'],
      ['2026-08', '2026-10'],
      ['2026-01', '2026-02'],
      ['2027-01', '2027-12'],
    ] as const) {
      expect(timeline.span(from, to)).toEqual(projectSpan(data, from, to))
    }
  })

  it('projects an empty ledger', () => {
    const empty = { ...data, entries: [] }
    expect(createTimeline(empty).span('2026-01', '2026-03')).toEqual(
      projectSpan(empty, '2026-01', '2026-03'),
    )
  })
})

describe('narrowToAccounts', () => {
  it('keeps only the side of a transfer that touches the chosen accounts', () => {
    const data: LedgerData = {
      banks: [],
      accounts: [makeAccount('cc', 1000), makeAccount('poup', 50)],
      categories: [],
      budgetGroups: [],
      entries: [
        makeEntry({ id: 'x', accountId: 'cc', amountCents: -10, startMonth: '2026-12' }),
        makeEntry({
          id: 't',
          kind: 'transfer',
          accountId: 'cc',
          toAccountId: 'poup',
          amountCents: -300,
          startMonth: '2026-12',
        }),
      ],
      parts: [],
      overrides: [],
      payments: [],
      feed: { connectedAccountIds: [], today: '2026-12-15' },
    }
    expect(narrowToAccounts(data, null)).toBe(data)
    const [month] = projectSpan(narrowToAccounts(data, ['poup']), '2026-12', '2026-12')
    expect(month?.landings.map((l) => l.entry.id)).toEqual(['t'])
    expect(month?.closingBalances).toEqual({ poup: 350 })
  })
})
