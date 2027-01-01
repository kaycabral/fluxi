import { describe, expect, it } from 'vitest'
import { cellOf, dayCells } from './calendar-views'
import { accountBalancesOn, balanceSnapshot } from './dashboard'
import { makeEntry, makeOverride } from './fixtures'
import { forecastMarks, type BankCoverage, type ForecastInput } from './forecast'
import { landingDate } from './payments'
import { anchoredAccounts, projectMonths } from './projection'
import type { Entry } from './types'

const TODAY = '2026-12-15'
const bankOf = (patch: Partial<BankCoverage> = {}): BankCoverage => ({
  accountId: 'checking',
  coveredFrom: '2026-01-01',
  seenOn: TODAY,
  ...patch,
})
const plan = (patch: Partial<Entry> & { createdOn?: string } = {}) => ({
  ...makeEntry({ startMonth: '2026-12', day: 14, ...patch }),
  createdOn: patch.createdOn ?? '2026-11-24',
})
const real = (patch: Partial<Entry> = {}) =>
  makeEntry({
    id: 'real',
    recurrence: 'none',
    startMonth: '2026-12',
    day: 14,
    fromBank: true,
    budgetGroup: null,
    ...patch,
  })
const marks = (patch: Partial<ForecastInput>, today = TODAY) =>
  forecastMarks(
    {
      coverage: [bankOf()],
      forecasts: [],
      overrides: [],
      payments: [],
      bank: [],
      ...patch,
    },
    today,
  )
const months = (m: { gone: readonly string[] }) => m.gone.map((key) => key.split('|')[1])

describe('forecastMarks', () => {
  it('gives way to the bank whatever the amount of a known bill', () => {
    const found = marks({
      forecasts: [plan()],
      bank: [real({ description: 'Pagamento LUZ S.A.', amountCents: -19240, day: 11 })],
    })
    expect(found).toEqual({ gone: ['e1|2026-12'], waiting: [] })
  })

  it('takes the user’s word for it, whatever the name and the amount', () => {
    const bank = [real({ description: 'Loja', amountCents: -900, day: 1, seriesId: 'e1' })]
    expect(marks({ forecasts: [plan()], bank }).gone).toEqual(['e1|2026-12'])
    expect(marks({ forecasts: [plan({ id: 'e2' })], bank }).gone).toEqual([])
  })

  it('recognizes what was paid early or from another bank', () => {
    const bank = [
      real({ description: 'Pix', counterpartyName: 'Maria Souza', accountId: 'other', day: 3 }),
    ]
    const forecasts = [plan({ description: 'Maria', amountCents: -30000, day: 16 })]
    expect(marks({ forecasts, bank }).gone).toEqual(['e1|2026-12'])
  })

  it('takes a category as evidence, and a bare amount only when it is the same, rare and close by', () => {
    const forecasts = [
      plan({ description: 'Empresa', kind: 'income', amountCents: 400000, categoryId: 'pay' }),
    ]
    const salary = { description: 'Folha mensal', kind: 'income' as const, amountCents: 500000 }
    expect(marks({ forecasts, bank: [real({ ...salary, categoryId: 'pay' })] }).gone).toHaveLength(
      1,
    )
    expect(marks({ forecasts, bank: [real(salary)] }).gone).toEqual([])
    expect(
      marks({ forecasts, bank: [real({ ...salary, amountCents: 400000 })] }).gone,
    ).toHaveLength(1)
    expect(
      marks({ forecasts, bank: [real({ ...salary, amountCents: 400000, day: 8 })] }).gone,
    ).toEqual([])
    const same = real({ ...salary, amountCents: 400000 })
    expect(marks({ forecasts, bank: [same, { ...same, id: 'again' }] }).gone).toEqual([])
    expect(marks({ forecasts, bank: [{ ...same, categoryId: 'loan' }] }).gone).toEqual([])
  })

  it('recognizes a known bill anywhere in its month', () => {
    const early = real({ description: 'LUZ S.A.', day: 2 })
    expect(marks({ forecasts: [plan({ day: 31 })], bank: [early] }).gone).toEqual(['e1|2026-12'])
  })

  it('takes any amount of a known bill of the same category', () => {
    const bill = real({ description: 'LUZ S.A.', amountCents: -90000, categoryId: 'energy' })
    const forecasts = [plan({ categoryId: 'energy' })]
    expect(marks({ forecasts, bank: [bill] }).gone).toHaveLength(1)
    expect(marks({ forecasts, bank: [{ ...bill, categoryId: null }] }).gone).toEqual([])
  })

  it('never takes money the other way, nor a transfer for an expense', () => {
    const forecasts = [plan()]
    expect(marks({ forecasts, bank: [real({ amountCents: 26000 })] }).gone).toEqual([])
    expect(marks({ forecasts, bank: [real({ kind: 'transfer', toAccountId: 'x' })] }).gone).toEqual(
      [],
    )
  })

  it('matches a transfer between two connected accounts, as far as both are seen', () => {
    const move = { kind: 'transfer' as const, toAccountId: 'other', budgetGroup: null }
    const forecasts = [plan({ ...move, description: 'Reserva', startMonth: '2026-10' })]
    const coverage = [
      bankOf({ coveredFrom: '2026-12-01', seenOn: '2026-12-14' }),
      bankOf({ accountId: 'other' }),
    ]
    const bank = [real({ ...move, description: 'Reserva' })]
    expect(months(marks({ forecasts, coverage, bank }))).toEqual(['2026-12'])
    expect(months(marks({ forecasts, coverage: coverage.toReversed(), bank }))).toEqual(['2026-12'])
    const elsewhere = [real({ ...move, description: 'Reserva', toAccountId: 'third' })]
    expect(marks({ forecasts, coverage, bank: elsewhere }).gone).toEqual([])
  })

  it('always settles a tie the same way', () => {
    const forecasts = [plan({ id: 'b' }), plan({ id: 'a' })]
    const bank = [real({ id: 'y' }), real({ id: 'x' })]
    expect(marks({ forecasts, bank: bank.slice(1) }).gone).toEqual(['a|2026-12'])
    expect(marks({ forecasts, bank }).gone).toHaveLength(2)
  })

  it('lets one transaction stand for one forecast only, the closest one', () => {
    const forecasts = [plan({ id: 'a', day: 10 }), plan({ id: 'b', day: 14 })]
    const found = marks({ forecasts, bank: [real()] })
    expect(found.gone).toEqual(['b|2026-12'])
    expect(found.waiting.map((w) => w.entryId)).toEqual(['a'])
  })

  it('waits for the bank a few days, then gives up', () => {
    const forecasts = [plan({ day: 10 })]
    expect(marks({ forecasts }).waiting).toEqual([
      { entryId: 'e1', competence: '2026-12', month: '2026-12' },
    ])
    const later = marks({ forecasts, coverage: [bankOf({ seenOn: '2026-12-16' })] }, '2026-12-16')
    expect(later).toEqual({ gone: ['e1|2026-12'], waiting: [] })
  })

  it('leaves alone what the bank cannot answer for', () => {
    const series = plan({ startMonth: '2026-10', day: 5 })
    // The connection stopped in November: from then on the plan is all there is.
    const stopped = marks({
      forecasts: [{ ...series, createdOn: '2026-09-01' }],
      coverage: [bankOf({ seenOn: '2026-11-20' })],
    })
    expect(months(stopped)).toEqual(['2026-10', '2026-11'])
    expect(stopped.waiting).toEqual([])
    // From before the bank's first day, or entered after it happened: a record.
    const since = marks({
      forecasts: [{ ...series, createdOn: '2026-09-01' }],
      coverage: [bankOf({ coveredFrom: '2026-11-01' })],
    })
    expect(months(since)).toEqual(['2026-11', '2026-12'])
    expect(months(marks({ forecasts: [{ ...series, createdOn: '2026-11-24' }] }))).toEqual([
      '2026-12',
    ])
    // Entered on its own day: the bank's is still to come.
    expect(months(marks({ forecasts: [{ ...series, createdOn: '2026-11-05' }] }))).toEqual([
      '2026-11',
      '2026-12',
    ])
    // Not a connected account, or a transfer to one the bank does not see.
    expect(marks({ forecasts: [plan({ accountId: 'card' })] }).waiting).toEqual([])
    const saving = plan({ kind: 'transfer', toAccountId: 'savings', day: 1 })
    expect(marks({ forecasts: [saving] })).toEqual({ gone: [], waiting: [] })
    // Between two the bank sees: only what both already reported can be gone.
    const both = marks({
      forecasts: [plan({ kind: 'transfer', toAccountId: 'savings', day: 1 })],
      coverage: [
        bankOf({}),
        bankOf({ accountId: 'savings', coveredFrom: '2026-12-01', seenOn: '2026-12-09' }),
      ],
    })
    expect(months(both)).toEqual(['2026-12'])
  })

  it('leaves the bill of a card to the sync: never matched, due until it is settled', () => {
    const bill = {
      kind: 'transfer' as const,
      accountId: 'checking',
      toAccountId: 'card',
      amountCents: -10000,
      recurrence: 'none' as const,
      repeatSource: 'bill' as const,
      day: 1,
      createdOn: '2026-12-10',
    }
    const coverage = [bankOf(), bankOf({ accountId: 'card' })]
    const bank = [real({ ...bill, id: 'paid', repeatSource: null })]
    expect(marks({ coverage, forecasts: [plan(bill)], bank })).toEqual({
      gone: [],
      waiting: [{ entryId: 'e1', competence: '2026-12', month: '2026-12' }],
    })
    // Made a series by the user, it gives way like any other.
    const series = plan({ ...bill, recurrence: 'monthly', createdOn: '2026-11-20' })
    expect(marks({ coverage, forecasts: [series], bank }).gone).toEqual(['e1|2026-12'])
  })

  it('keeps a paid one on its day, and a skipped one out', () => {
    const payment = { entryId: 'e1', month: '2026-12', paidOn: '2026-12-14' }
    expect(marks({ forecasts: [plan()], payments: [payment] })).toEqual({ gone: [], waiting: [] })
    const overrides = [makeOverride({ month: '2026-12', skipped: true })]
    expect(marks({ forecasts: [plan()], overrides }).waiting).toEqual([])
  })
})

describe('the projection under forecasts', () => {
  const accounts = [{ id: 'checking', openingBalanceCents: 100000 }]
  const project = (entries: Entry[], input: Partial<ForecastInput>, today = TODAY) => {
    const forecasts = marks({ ...input, coverage: [bankOf({ seenOn: today })] }, today)
    const ledger = { entries, overrides: [] }
    const feed = { connectedAccountIds: ['checking'], today, forecasts }
    return projectMonths({
      ...ledger,
      accounts: anchoredAccounts(accounts, ledger, feed),
      months: ['2026-12', '2027-01'],
      feed,
    })
  }

  it('counts the real one alone, and next month is still planned', () => {
    const [planned, paid] = [plan(), real({ amountCents: -19240 })]
    const [december, january] = project([planned, paid], { forecasts: [planned], bank: [paid] })
    expect(december?.landings.map((l) => l.entry.id)).toEqual(['real'])
    expect(december?.totals.expenseCents).toBe(19240)
    expect(december?.closingBalances.checking).toBe(80760)
    expect(january?.landings.map((l) => l.entry.id)).toEqual(['e1'])
  })

  it('still takes from the balance ahead what the bank has not shown', () => {
    const planned = plan()
    const [december] = project([planned], { forecasts: [planned] })
    expect(december?.landings.map(landingDate)).toEqual(['2026-12-14'])
    expect(december?.counted.map((l) => [landingDate(l), l.dueOn])).toEqual([
      ['2026-12-15', '2026-12-14'],
    ])
    expect(december?.openingBalances.checking).toBe(100000)
    expect(december?.closingBalances.checking).toBe(74000)
  })

  it('closes the month with what is due on its last day', () => {
    const planned = plan({ recurrence: 'none', day: 31 })
    const [december, january] = project([planned], { forecasts: [planned] }, '2026-12-31')
    if (december === undefined) throw new Error('no December')
    expect(december?.landings.map(landingDate)).toEqual(['2026-12-31'])
    expect(december?.totals.expenseCents).toBe(26000)
    expect(december?.closingBalances.checking).toBe(74000)
    // What every calendar view, on the phone and on the desktop, shows for the day.
    expect(cellOf(dayCells([december], null), '2026-12-31').endBalanceCents).toBe(74000)
    // The bank's balance right now does not have it.
    expect(balanceSnapshot([december], '2026-12-31')).toEqual({
      todayCents: 100000,
      monthEndCents: 74000,
    })
    expect(accountBalancesOn(december, 31)).toEqual({ checking: 100000 })
    expect(january?.landings).toEqual([])
    expect(january?.totals.expenseCents).toBe(0)
    expect(january?.counted).toEqual([])
    expect(january?.closingBalances.checking).toBe(74000)
  })
})
