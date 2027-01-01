import { describe, expect, it } from 'vitest'
import { SALARY, makeEntry, makeOverride } from './fixtures'
import { monthRange } from './month'
import {
  anchoredAccounts,
  dailyBalance,
  effectOn,
  firstLandingMonth,
  projectMonths,
  type MonthResult,
} from './projection'

const accounts = [
  { id: 'checking', openingBalanceCents: 100000 },
  { id: 'nubank', openingBalanceCents: 20000 },
] as const

const salary = makeEntry({
  id: 'salary',
  kind: 'income',
  categoryId: SALARY.id,
  description: 'Salário',
  budgetGroup: null,
  amountCents: 500000,
  day: 5,
  startMonth: '2026-11',
})
const rent = makeEntry({ id: 'rent', amountCents: -200000, day: 10, budgetGroup: 'essential' })
const gym = makeEntry({
  id: 'gym',
  amountCents: -13000,
  day: 5,
  budgetGroup: 'comfort',
  accountId: 'nubank',
})
const misc = makeEntry({ id: 'misc', amountCents: -10000, day: 28, budgetGroup: null })
const transfer = makeEntry({
  id: 'transfer',
  kind: 'transfer',
  description: 'Para o Nubank',
  amountCents: -40000,
  day: 6,
  budgetGroup: null,
  toAccountId: 'nubank',
})

function project(from = '2026-12') {
  return projectMonths({
    categories: [SALARY],
    entries: [rent, gym, misc, transfer, salary],
    overrides: [],
    accounts,
    months: monthRange(from, '2027-01'),
  })
}

function monthOf(results: MonthResult[], month: string): MonthResult {
  const found = results.find((r) => r.month === month)
  if (found === undefined) throw new Error(`missing ${month}`)
  return found
}

describe('projectMonths', () => {
  it('totals income, expenses (without transfers), net and budget groups', () => {
    const december = monthOf(project(), '2026-12')
    expect(december.totals.incomeCents).toBe(500000)
    expect(december.totals.expenseCents).toBe(223000)
    expect(december.totals.netCents).toBe(277000)
    expect(december.totals.byBudgetGroup).toEqual({ essential: 200000, comfort: 13000 })
    expect(december.totals.unallocatedCents).toBe(10000)
  })

  it('takes refunds off the expenses and reversals off the income, never the other way', () => {
    const refund = makeEntry({ id: 'refund', amountCents: 5000, day: 5, budgetGroup: 'comfort' })
    const reversal = makeEntry({
      id: 'reversal',
      kind: 'income',
      categoryId: SALARY.id,
      budgetGroup: null,
      amountCents: -1000,
    })
    const [, december] = projectMonths({
      categories: [SALARY],
      entries: [gym, refund, reversal, salary],
      overrides: [],
      accounts,
      months: monthRange('2026-11', '2026-12'),
    })
    if (december === undefined) throw new Error('missing december')
    expect(december.totals).toEqual({
      incomeCents: 499000,
      inflowCents: 499000,
      unclassifiedCents: 0,
      expenseCents: 8000,
      netCents: 491000,
      byBudgetGroup: { comfort: 8000 },
      unallocatedCents: 0,
    })
    // A refund is an inflow: same day, it lands before the outflows.
    expect(december.landings.map((l) => l.entry.id)).toEqual([
      'refund',
      'salary',
      'gym',
      'reversal',
    ])
    // November counts too now: gym (−13000) and salary (+500000) land there first.
    expect(december.closingBalances).toEqual({ checking: 1108000, nubank: -6000 })
  })

  it('reads money in by its main category, and only "Renda" is income', () => {
    const categories = [
      SALARY,
      { id: 'loan', groupName: 'Empréstimos', defaultBudgetGroup: 'essential' },
      { id: 'dinner', groupName: 'Comida e bebida', defaultBudgetGroup: 'guilt_free' },
      { id: 'refund', groupName: 'Gastos diversos', defaultBudgetGroup: null },
    ]
    const received = (id: string, amountCents: number, categoryId: string | null) =>
      makeEntry({ id, kind: 'income', budgetGroup: null, amountCents, categoryId })
    const [december] = projectMonths({
      entries: [
        received('salary', 500000, SALARY.id),
        received('loan', 90000, 'loan'),
        received('pix', 7000, null),
        received('gone', 300, 'deleted-category'),
        received('split-bill', 4000, 'dinner'),
        received('money-back', 1000, 'refund'),
        makeEntry({ id: 'dinner', amountCents: -10000, budgetGroup: 'guilt_free' }),
      ],
      overrides: [],
      accounts,
      categories,
      months: ['2026-12'],
    })
    expect(december?.totals).toEqual({
      incomeCents: 500000,
      inflowCents: 597300,
      unclassifiedCents: 7300,
      expenseCents: 5000,
      // What the balances moved, whatever each inflow was.
      netCents: 592300,
      byBudgetGroup: { guilt_free: 6000 },
      unallocatedCents: -1000,
    })
  })

  it('orders landings by day, income first within a day, then input order', () => {
    const december = monthOf(project(), '2026-12')
    expect(december.landings.map((l) => l.entry.id)).toEqual([
      'salary',
      'gym',
      'transfer',
      'rent',
      'misc',
    ])
  })

  it('accumulates balances month by month from the opening balances', () => {
    const [december, january] = project()
    expect(december?.openingBalances).toEqual({ checking: 100000, nubank: 20000 })
    expect(december?.closingBalances).toEqual({
      checking: 100000 + 500000 - 200000 - 10000 - 40000,
      nubank: 20000 + 40000 - 13000,
    })
    expect(january?.openingBalances).toEqual(december?.closingBalances)
    expect(january?.closingBalances).toEqual({ checking: 600000, nubank: 74000 })
  })

  it('counts every projected month, the first one from the opening balances', () => {
    const [november, december] = project('2026-11')
    expect(november?.openingBalances).toEqual({ checking: 100000, nubank: 20000 })
    expect(november?.totals.incomeCents).toBe(500000)
    expect(december?.openingBalances).toEqual(november?.closingBalances)
  })

  it('moves transfers between accounts without touching totals', () => {
    const [result] = projectMonths({
      categories: [SALARY],
      entries: [transfer],
      overrides: [],
      accounts,
      months: ['2026-12'],
    })
    expect(result?.totals).toMatchObject({
      incomeCents: 0,
      expenseCents: 0,
      netCents: 0,
    })
    expect(result?.closingBalances).toEqual({ checking: 60000, nubank: 60000 })
  })

  it('sorts the months it is given and starts unknown accounts at zero', () => {
    const results = projectMonths({
      categories: [SALARY],
      entries: [makeEntry({ accountId: 'ghost', amountCents: -500 })],
      overrides: [],
      accounts: [],
      months: ['2026-10', '2026-09'],
    })
    expect(results.map((r) => r.month)).toEqual(['2026-09', '2026-10'])
    expect(results[1]?.closingBalances).toEqual({ ghost: -1000 })
  })

  it('applies overrides and the months each entry has', () => {
    const once = (id: string, month: string, amountCents: number) =>
      makeEntry({
        id,
        kind: 'income',
        categoryId: SALARY.id,
        budgetGroup: null,
        amountCents,
        startMonth: month,
        endMonth: month,
      })
    const results = projectMonths({
      categories: [SALARY],
      entries: [once('advance', '2026-12', 400000), once('rest', '2027-01', 600000), rent],
      overrides: [makeOverride({ entryId: 'rent', month: '2027-01', skipped: true })],
      accounts,
      months: monthRange('2026-12', '2027-01'),
    })
    expect(results.map((r) => [r.totals.incomeCents, r.totals.expenseCents])).toEqual([
      [400000, 200000],
      [600000, 0],
    ])
    expect(results[1]?.closingBalances.checking).toBe(100000 + 1000000 - 200000)
  })
})

describe('projectMonths with benefit accounts', () => {
  const benefitAccounts = [
    { id: 'checking', openingBalanceCents: 100000 },
    { id: 'va', openingBalanceCents: 5000 },
  ] as const
  const voucher = makeEntry({
    id: 'voucher',
    kind: 'income',
    categoryId: SALARY.id,
    budgetGroup: null,
    amountCents: 80000,
    day: 1,
    accountId: 'va',
  })
  const groceries = makeEntry({
    id: 'groceries',
    amountCents: -30000,
    day: 8,
    budgetGroup: 'essential',
    accountId: 'va',
  })
  const topUp = makeEntry({
    id: 'top-up',
    kind: 'transfer',
    amountCents: -10000,
    day: 9,
    budgetGroup: null,
    accountId: 'checking',
    toAccountId: 'va',
  })

  function projectBuckets(entries = [salary, rent, voucher, groceries]) {
    const [result] = projectMonths({
      categories: [SALARY],
      entries,
      overrides: [],
      accounts: benefitAccounts,
      months: ['2026-12'],
    })
    if (result === undefined) throw new Error('no month')
    return result
  }

  it('counts benefit income and expenses like any other account', () => {
    const { totals, closingBalances } = projectBuckets()
    expect(totals).toMatchObject({
      incomeCents: 580000,
      expenseCents: 230000,
      netCents: 350000,
    })
    expect(totals.byBudgetGroup.essential).toBe(230000)
    expect(closingBalances).toEqual({ checking: 400000, va: 55000 })
  })

  it('never counts a transfer as income or expense', () => {
    const { totals } = projectBuckets([topUp])
    expect(totals).toMatchObject({ incomeCents: 0, expenseCents: 0, unallocatedCents: 0 })
  })
})

describe('effectOn', () => {
  it('is signed per account and zero for unrelated accounts', () => {
    const december = monthOf(project(), '2026-12')
    const byId = (id: string) => {
      const landing = december.landings.find((l) => l.entry.id === id)
      if (landing === undefined) throw new Error(id)
      return landing
    }
    expect(effectOn(byId('salary'), 'checking')).toBe(500000)
    expect(effectOn(byId('rent'), 'checking')).toBe(-200000)
    expect(effectOn(byId('rent'), 'nubank')).toBe(0)
    expect(effectOn(byId('transfer'), 'checking')).toBe(-40000)
    expect(effectOn(byId('transfer'), 'nubank')).toBe(40000)
    expect(effectOn(byId('transfer'), 'other')).toBe(0)
  })
})

describe('dailyBalance', () => {
  it('runs the balance of all accounts with its minimum and day', () => {
    const december = monthOf(project(), '2026-12')
    const daily = dailyBalance(december, null)
    expect(daily).toMatchObject({ openingCents: 120000, closingCents: 397000 })
    expect(
      daily?.rows.map((r) => [r.landing.entry.id, r.effectCents, r.balanceAfterCents]),
    ).toEqual([
      ['salary', 500000, 620000],
      ['gym', -13000, 607000],
      ['transfer', 0, 607000],
      ['rent', -200000, 407000],
      ['misc', -10000, 397000],
    ])
    expect(daily).toMatchObject({ minBalanceCents: 120000, minDay: 1 })
  })

  it('filters to the given accounts and finds the lowest point', () => {
    const results = projectMonths({
      categories: [SALARY],
      entries: [rent, transfer, gym, salary],
      overrides: [makeOverride({ entryId: 'salary', month: '2026-12', day: 20 })],
      accounts,
      months: ['2026-12'],
    })
    const daily = dailyBalance(monthOf(results, '2026-12'), ['checking'])
    expect(daily?.rows.map((r) => r.landing.entry.id)).toEqual(['transfer', 'rent', 'salary'])
    expect(daily).toMatchObject({
      openingCents: 100000,
      minBalanceCents: -140000,
      minDay: 10,
      closingCents: 360000,
    })
    const nubank = dailyBalance(monthOf(results, '2026-12'), ['nubank'])
    expect(nubank?.rows.map((r) => r.effectCents)).toEqual([-13000, 40000])
    // An account the month does not know starts at zero.
    expect(dailyBalance(monthOf(results, '2026-12'), ['ghost']).openingCents).toBe(0)
  })
})

describe('firstLandingMonth', () => {
  it('is the earliest start month, null without entries', () => {
    expect(firstLandingMonth([salary, rent, gym])).toBe('2026-09')
    expect(firstLandingMonth([salary])).toBe('2026-11')
    expect(firstLandingMonth([])).toBeNull()
  })
})

describe('projectMonths with bank-fed accounts', () => {
  const planned = makeEntry({ id: 'planned', amountCents: -1000, day: 10, startMonth: '2026-12' })
  const fromBank = makeEntry({
    id: 'bank',
    fromBank: true,
    amountCents: -3000,
    day: 8,
    recurrence: 'none',
    startMonth: '2026-12',
  })
  const elsewhere = makeEntry({
    id: 'elsewhere',
    amountCents: -500,
    day: 2,
    accountId: 'nubank',
    startMonth: '2026-12',
  })
  const toNubank = makeEntry({
    id: 'to-nubank',
    kind: 'transfer',
    budgetGroup: null,
    amountCents: -700,
    day: 3,
    toAccountId: 'nubank',
    startMonth: '2026-12',
  })
  const ledger = { entries: [planned, fromBank, elsewhere, toNubank], overrides: [] }
  const run = (today: string, connectedAccountIds = ['checking']) =>
    projectMonths({
      categories: [SALARY],
      ...ledger,
      accounts: anchoredAccounts(accounts, ledger, { connectedAccountIds, today }),
      months: ['2026-12', '2027-01'],
    })
  const ids = (result: MonthResult | undefined) => result?.landings.map((l) => l.entry.id)

  it('counts what was added by hand next to what the bank sent', () => {
    const [december] = run('2026-12-10')
    expect(ids(december)).toEqual(['elsewhere', 'to-nubank', 'bank', 'planned'])
    expect(december?.totals.expenseCents).toBe(3500 + Math.abs(planned.amountCents))
  })

  it('keeps the connected balance today at the bank’s, whatever was added by hand', () => {
    const [december, january] = run('2026-12-10')
    // The other side of the hand-made transfer has no bank to say its balance.
    expect(december?.closingBalances).toEqual({
      checking: 100000 - 3000,
      nubank: 20000 - 500 + 700,
    })
    // From tomorrow on it moves like any balance: January repeats what is monthly.
    const next = (january?.landings ?? []).reduce((sum, l) => sum + effectOn(l, 'checking'), 0)
    expect(january?.closingBalances.checking).toBe(100000 - 3000 + next)
  })

  it('makes up only for what already happened', () => {
    const [december] = run('2026-12-09')
    expect(december?.closingBalances.checking).toBe(100000 - 3000 + planned.amountCents)
  })

  it('makes up for the transfers that came in, on each connected account', () => {
    // Out of an account without a bank, into a connected one; the other has nothing by hand.
    const entries = [
      makeEntry({
        id: 'in',
        kind: 'transfer',
        amountCents: -700,
        accountId: 'checking',
        toAccountId: 'nubank',
        day: 5,
        recurrence: 'none',
        startMonth: '2026-12',
      }),
    ]
    const idle = { id: 'idle', openingBalanceCents: 42 }
    const anchored = anchoredAccounts(
      [...accounts, idle],
      { entries, overrides: [] },
      { connectedAccountIds: ['nubank', 'idle'], today: '2026-12-10' },
    )
    expect(anchored.map((a) => [a.id, a.openingBalanceCents])).toEqual([
      ['checking', 100000],
      ['nubank', 20000 - 700],
      ['idle', 42],
    ])
  })

  it('changes nothing without connected accounts, or without anything by hand', () => {
    expect(
      anchoredAccounts(accounts, ledger, { connectedAccountIds: [], today: '2026-12-31' }),
    ).toBe(accounts)
    expect(
      anchoredAccounts(
        accounts,
        { ...ledger, entries: [fromBank] },
        { connectedAccountIds: ['checking'], today: '2026-12-31' },
      ),
    ).toBe(accounts)
  })
})
