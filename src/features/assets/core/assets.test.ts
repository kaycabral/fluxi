import { makeEntry } from '@/features/ledger/core/fixtures'
import { projectMonths } from '@/features/ledger/core/projection'
import { describe, expect, it } from 'vitest'
import {
  assetMarks,
  byYield,
  hasAssets,
  investedByGoal,
  limitUse,
  loanProgress,
  lowBalances,
  netWorth,
  NO_ASSETS,
  tightCards,
  yieldOf,
} from './assets'
import { makeInvestment, makeLoan } from './fixtures'

const TODAY = '2026-12-15'

describe('yieldOf', () => {
  it('tells the total and the pace of a year', () => {
    const found = yieldOf(makeInvestment())
    expect(found?.total).toBeCloseTo(0.05)
    expect(found?.yearly).toBeCloseTo(1.05 ** (365 / 183) - 1)
  })

  it('weighs what was redeemed on the way by its days', () => {
    // Half of it left halfway: the same profit over less money is a better pace.
    const half = yieldOf(makeInvestment({ averageCents: 75_000 }))
    expect(half?.total).toBeCloseTo(0.05)
    expect(half?.yearly).toBeGreaterThan(yieldOf(makeInvestment())?.yearly ?? 1)
  })

  it('says no more than what it knows', () => {
    expect(yieldOf(makeInvestment({ investedCents: 0 }))).toBeNull()
    expect(yieldOf(makeInvestment({ firstOn: '2026-12-01' }))?.yearly).toBeNull()
    expect(yieldOf(makeInvestment({ firstOn: null }))?.yearly).toBeNull()
    expect(yieldOf(makeInvestment({ lastOn: null }))?.yearly).toBeNull()
    expect(yieldOf(makeInvestment({ averageCents: 0 }))?.yearly).toBeNull()
  })

  it('orders from the best to the worst, the unknown last', () => {
    const [good, bad, unknown, twin] = [
      makeInvestment({ id: 'good', profitCents: 9_000 }),
      makeInvestment({ id: 'bad', profitCents: 1_000 }),
      makeInvestment({ id: 'unknown', investedCents: 0 }),
      makeInvestment({ id: 'a-twin', investedCents: 0 }),
    ]
    expect(byYield([unknown, bad, good, twin]).map((i) => i.id)).toEqual([
      'good',
      'bad',
      'a-twin',
      'unknown',
    ])
  })
})

describe('what is owned and owed', () => {
  const accounts = [
    { id: 'cc', type: 'checking' },
    { id: 'card', type: 'credit' },
    { id: 'fund', type: 'investment' },
  ] as const

  it('adds accounts and investments and takes the debts', () => {
    const settled = makeLoan({ settled: true, remainingCents: 999 })
    expect(
      netWorth({ cc: 200_000, card: -30_000, fund: 10_000 }, accounts, {
        investments: [makeInvestment()],
        loans: [makeLoan(), settled],
        cards: [],
      }),
    ).toEqual({
      accountsCents: 200_000,
      investedCents: 115_000,
      debtCents: 630_000,
      totalCents: -315_000,
    })
  })

  it('knows when there is more than the accounts', () => {
    expect(hasAssets(NO_ASSETS)).toBe(false)
    expect(hasAssets({ ...NO_ASSETS, investments: [makeInvestment({ balanceCents: 0 })] })).toBe(
      false,
    )
    expect(hasAssets({ ...NO_ASSETS, loans: [makeLoan()] })).toBe(true)
  })

  it('reads the progress of a loan and the use of a limit', () => {
    expect(loanProgress(makeLoan())).toBe(0.25)
    expect(loanProgress(makeLoan({ installmentsPaid: null }))).toBeNull()
    expect(loanProgress(makeLoan({ installmentsTotal: 0 }))).toBeNull()
    const card = (limitCents: number, availableCents: number) => ({
      accountId: 'card',
      limitCents,
      availableCents,
    })
    expect(limitUse(card(1000, 250))).toBe(0.75)
    expect(limitUse(card(0, 0))).toBeNull()
    expect(tightCards([card(1000, 200), card(1000, 100), card(0, 0)])).toEqual([
      { card: card(1000, 100), use: 0.9 },
    ])
  })

  it('adds up what each goal has invested', () => {
    expect(
      investedByGoal([
        makeInvestment({ goalId: 'g' }),
        makeInvestment({ goalId: 'g', balanceCents: 5_000 }),
        makeInvestment({ goalId: 'over', balanceCents: 0 }),
        makeInvestment(),
      ]),
    ).toEqual({ g: 110_000 })
  })

  it('marks when an investment is due and when it can be redeemed', () => {
    const investments = [
      makeInvestment({ id: 'a', liquidOn: '2027-01-05' }),
      makeInvestment({ id: 'b', dueOn: null, liquidOn: '2026-12-01' }),
      makeInvestment({ id: 'c', balanceCents: 0 }),
    ]
    expect(assetMarks({ ...NO_ASSETS, investments }, TODAY)).toEqual([
      { id: 'a-due', date: '2027-01-20', label: 'Vence: CDB Exemplo' },
      { id: 'a-liquid', date: '2027-01-05', label: 'Já pode resgatar: CDB Exemplo' },
    ])
  })
})

describe('lowBalances', () => {
  const ACCOUNT = {
    id: 'cc',
    bankId: 'bank',
    name: 'Conta',
    type: 'checking' as const,
    openingBalanceCents: 20_000,
    archived: false,
  }
  const project = (moves: [startMonth: string, day: number, cents: number][]) =>
    projectMonths({
      accounts: [ACCOUNT],
      entries: moves.map(([startMonth, day, amountCents], i) =>
        makeEntry({
          id: `e${i}`,
          kind: amountCents < 0 ? 'expense' : 'income',
          accountId: ACCOUNT.id,
          startMonth,
          day,
          amountCents,
        }),
      ),
      overrides: [],
      months: ['2026-12', '2027-01', '2027-02'],
    })
  const low = (...moves: Parameters<typeof project>[0]) =>
    lowBalances(project(moves), [ACCOUNT], TODAY)

  it('puts first what is shortest, of the accounts short on the same day', () => {
    const accounts = ['less', 'more'].map((id) => ({ ...ACCOUNT, id }))
    const results = projectMonths({
      accounts,
      entries: accounts.map(({ id }, i) =>
        makeEntry({
          id,
          accountId: id,
          startMonth: '2027-01',
          day: 5,
          amountCents: -25_000 - i * 10_000,
        }),
      ),
      overrides: [],
      months: ['2026-12', '2027-01'],
    })
    expect(lowBalances(results, accounts, TODAY).map((l) => l.accountId)).toEqual(['more', 'less'])
  })

  it('says the first day short and what is missing on the worst one', () => {
    expect(low(['2027-01', 5, -25_000], ['2027-01', 20, -10_000])).toEqual([
      {
        accountId: ACCOUNT.id,
        date: '2027-01-05',
        firstMissingCents: 5_000,
        worstDate: '2027-01-20',
        missingCents: 15_000,
      },
    ])
  })

  it('looks at the end of the day, and no further than next month', () => {
    expect(low(['2027-01', 5, -25_000], ['2027-01', 5, 9_000])).toEqual([])
    expect(low(['2027-02', 5, -25_000])).toEqual([])
  })

  it('is no news when it already was below zero', () => {
    expect(low(['2026-12', 3, -25_000], ['2027-01', 5, -100])).toEqual([])
    expect(low(['2026-12', 15, -25_000])).toMatchObject([{ date: TODAY }])
  })

  it('lists the first to run out first', () => {
    const accounts = [
      { id: 'late', type: 'checking' as const, archived: false },
      { id: 'soon', type: 'checking' as const, archived: false },
      { id: 'card', type: 'credit' as const, archived: false },
    ]
    const landing = (accountId: string, day: number) => ({
      entry: makeEntry({ accountId, amountCents: -100, day }),
      month: '2026-12',
      competence: '2026-12',
      day,
      amountCents: -100,
    })
    const zero = { late: 0, soon: 0, card: 0 }
    const [real] = project([])
    if (real === undefined) throw new Error('not projected')
    const landings = [landing('soon', 20), landing('card', 21), landing('late', 22)].map((l) => ({
      ...l,
      installment: null,
    }))
    const month = {
      ...real,
      landings,
      counted: landings,
      openingBalances: zero,
      closingBalances: zero,
    }
    expect(lowBalances([month], accounts, TODAY).map((l) => l.accountId)).toEqual(['soon', 'late'])
    expect(lowBalances([], accounts, TODAY)).toEqual([])
  })
})
