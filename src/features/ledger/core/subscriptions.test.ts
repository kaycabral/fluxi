import { describe, expect, it } from 'vitest'
import { makeEntry, makeOverride } from './fixtures'
import { landingDate } from './payments'
import { originLabel, subscriptionsOf } from './subscriptions'
import type { Entry, EntryOverride } from './types'
import type { LedgerData } from './view'

const TODAY = '2026-12-15'

const dataOf = (entries: Entry[], overrides: EntryOverride[]): LedgerData => ({
  banks: [],
  accounts: [],
  categories: [],
  budgetGroups: [],
  entries,
  overrides,
  payments: [],
  feed: { connectedAccountIds: [], today: TODAY },
})

const found = (entries: Entry[], overrides: EntryOverride[] = []) => {
  const { items, monthlyCents } = subscriptionsOf(dataOf(entries, overrides), TODAY)
  const when = (i: (typeof items)[number]) => (i.next === null ? 'over' : landingDate(i.next))
  return { monthlyCents, items: items.map((i) => `${i.entry.id} ${when(i)}`) }
}

const series = (id: string, patch: Partial<Entry>) =>
  makeEntry({
    id,
    startMonth: '2026-10',
    day: 10,
    amountCents: -10000,
    subscription: true,
    ...patch,
  })

describe('subscriptionsOf', () => {
  it('lists the running ones by their next date, with what they weigh a month', () => {
    const domain = { recurrence: 'yearly', startMonth: '2026-03', amountCents: -12000 } as const
    expect(found([series('domain', domain), series('tv', {}), series('net', { day: 20 })])).toEqual(
      { monthlyCents: 21000, items: ['net 2026-12-20', 'tv 2027-01-10', 'domain 2027-03-10'] },
    )
  })

  it('goes by what was said, never by the name', () => {
    expect(
      found([
        series('named', { description: 'Assinatura Netflix', subscription: null }),
        series('refused', { subscription: false }),
        series('income', { kind: 'income', amountCents: 100 }),
        series('once', { recurrence: 'none' }),
        series('renamed', { description: 'Café' }),
      ]).items,
    ).toEqual(['renamed 2027-01-10'])
  })

  it('keeps the ones that are over at the end, the latest first', () => {
    expect(
      found(
        [
          series('old', { endMonth: '2026-10' }),
          series('last', { endMonth: '2026-12' }),
          series('also', { endMonth: '2026-10', description: 'Água' }),
          series('on', { day: 20 }),
        ],
        [makeOverride({ entryId: 'on', month: '2026-12', skipped: true, deleted: true })],
      ),
    ).toEqual({
      monthlyCents: 10000,
      items: ['on 2027-01-20', 'last over', 'also over', 'old over'],
    })
  })
})

describe('originLabel', () => {
  it('says who told it repeats', () => {
    expect(originLabel({ repeatSource: 'detected' })).toBe('Detectada')
    expect(originLabel({ repeatSource: 'marked' })).toBe('Marcada por você')
    expect(originLabel({ repeatSource: null })).toBe('Cadastrada por você')
  })
})
