import { describe, expect, it } from 'vitest'
import { makeEntry } from './fixtures'
import { monthRange } from './month'
import { projectMonths } from './projection'
import {
  activeFilters,
  budgetGroupMonthQuery,
  EMPTY_SEARCH_QUERY,
  landingDay,
  ledgerSpan,
  monthQuery,
  NO_CATEGORY,
  orderedRange,
  parseSearchParams,
  quickResults,
  searchAccountIds,
  searchOccurrences,
  searchParamsOf,
  searchWords,
  unclassifiedMonthQuery,
  withNextOnly,
  type SearchContext,
} from './search'

const ctx: SearchContext = {
  budgetGroups: [
    { key: 'comfort', name: 'Conforto', color: 'orange', goal: 'limit', sort: 1, archived: false },
  ],
  banks: [
    { id: 'btg', name: 'BTG' },
    { id: 'nu', name: 'Nubank' },
  ],
  accounts: [
    { id: 'cc', bankId: 'btg', name: 'Conta', type: 'checking' },
    { id: 'nucc', bankId: 'nu', name: 'Conta', type: 'checking' },
  ],
  categories: [
    { id: 'cat-salary', groupName: 'Renda', name: 'Salário' },
    { id: 'cat-power', groupName: 'Contas', name: 'Energia elétrica' },
    { id: 'cat-net', groupName: 'Contas', name: 'Internet' },
  ],
}

const salary = makeEntry({
  id: 'salary',
  kind: 'income',
  description: 'Salário (Adiantamento)',
  amountCents: 400000,
  day: 20,
  accountId: 'cc',
  categoryId: 'cat-salary',
  budgetGroup: null,
  startMonth: '2026-12',
  tags: ['trabalho'],
})
const salaryRest = {
  ...salary,
  id: 'salary-rest',
  description: 'Salário (Saldo)',
  amountCents: 600000,
  day: 5,
  startMonth: '2027-01',
}
const power = makeEntry({
  id: 'power',
  description: 'Luz',
  amountCents: -26000,
  accountId: 'cc',
  categoryId: 'cat-power',
  startMonth: '2026-12',
})
const net = makeEntry({
  id: 'net',
  description: 'Internet',
  amountCents: -12000,
  accountId: 'nucc',
  categoryId: 'cat-net',
  budgetGroup: 'comfort',
  startMonth: '2026-12',
})
const transfer = makeEntry({
  id: 'tr',
  kind: 'transfer',
  description: 'Para o Nubank',
  amountCents: -40000,
  accountId: 'cc',
  toAccountId: 'nucc',
  budgetGroup: null,
  startMonth: '2026-12',
})
const loose = makeEntry({
  id: 'loose',
  description: 'Avulso',
  merchantName: 'Padaria Veneza',
  amountCents: -5000,
  accountId: 'cc',
  budgetGroup: null,
  recurrence: 'none',
  startMonth: '2027-01',
})

const months = projectMonths({
  entries: [salary, salaryRest, power, net, transfer, loose],
  overrides: [],
  accounts: [
    { id: 'cc', openingBalanceCents: 0 },
    { id: 'nucc', openingBalanceCents: 0 },
  ],
  months: monthRange('2026-12', '2027-02'),
})

const base = EMPTY_SEARCH_QUERY

describe('search by value', () => {
  const found = (text: string) =>
    searchOccurrences(months, { ...base, text }, ctx).map((o) => o.landing.entry.id)

  it('reads what is typed as the start of an amount, however it is written', () => {
    const cents = (text: string) => searchWords(text).map((w) => w.cents)
    expect(cents('150')).toEqual([{ from: 15000, to: 15099 }])
    expect(cents('150,5')).toEqual([{ from: 15050, to: 15059 }])
    for (const text of ['1234,56', '1.234,56', '1234.56', 'R$ 1.234,56', '-R$\u00a01.234,56'])
      expect(cents(text), text).toEqual([{ from: 123456, to: 123456 }])
    expect(cents('1.234')).toEqual([{ from: 123400, to: 123499 }])
    expect(cents('mercado 12/10 3x 1,234 r$')).toEqual([null, null, null, null, null])
  })

  it('finds the amount on the row, whatever its sign', () => {
    expect(found('260')).toEqual(['power', 'power', 'power'])
    expect(found('R$ 260,00')).toHaveLength(3)
    expect(found('260,01')).toEqual([])
    expect(found('400')).toContain('tr')
    expect(found('internet 120')).toEqual(['net', 'net', 'net'])
    expect(found('luz 120')).toEqual([])
    // Each entry by its own amount, never by what they add up to.
    expect(found('10.000')).toEqual([])
    expect(found('4000')).toContain('salary')
  })
})

describe('search query in the URL', () => {
  const parse = (search: string) => parseSearchParams(new URLSearchParams(search))

  it('starts with no filter at all', () => {
    expect(parse('')).toEqual(EMPTY_SEARCH_QUERY)
    expect(searchParamsOf(EMPTY_SEARCH_QUERY)).toBe('')
  })

  it('round-trips a query with only what differs from no filter', () => {
    const query = {
      ...EMPTY_SEARCH_QUERY,
      text: 'luz & gás',
      from: '2027-01-05',
      to: '2027-03-31',
      budgetGroup: 'essential',
      status: 'paid' as const,
    }
    const search = searchParamsOf(query)
    expect(search).toBe(
      'q=luz+%26+g%C3%A1s&de=2027-01-05&ate=2027-03-31&grupo=essential&status=paid',
    )
    expect(parse(search)).toEqual(query)
  })

  it('ignores the old "Dinheiro" filter of a saved link', () => {
    expect(parse('dinheiro=benefit')).toEqual(EMPTY_SEARCH_QUERY)
  })

  it('drops bad params and orders a reversed period', () => {
    expect(parse('grupo=No+pe!&de=2027-13-01&tipo=expense&ordem=x')).toEqual({
      ...EMPTY_SEARCH_QUERY,
      kind: 'expense',
    })
    expect(parse('de=2027-05-10&ate=2027-01-01').to).toBe('2027-05-10')
  })
})

describe('searchOccurrences', () => {
  it('lists occurrences (not series) with signed values', () => {
    const all = searchOccurrences(months, base, ctx)
    // Dec: 1 salary (the advance), power, net, transfer; Jan: 2 salaries + 3 + loose; Feb: 2 + 3.
    expect(all).toHaveLength(4 + 6 + 5)
    const values = all.map((o) => o.valueCents)
    expect(values.filter((v) => v > 0).reduce((a, b) => a + b, 0)).toBe(400000 + 1000000 + 1000000)
    expect(values.filter((v) => v < 0).reduce((a, b) => a + b, 0)).toBe(-(38000 * 3 + 5000))
  })

  it('filters by text, kind, account, category, budget group and tag', () => {
    const count = (q: Partial<typeof base>) =>
      searchOccurrences(months, { ...base, ...q }, ctx).length
    expect(count({ text: 'LUZ' })).toBe(3)
    // Accents and case don't matter, either way round.
    expect(count({ text: 'salario' })).toBe(count({ text: 'Salário' }))
    expect(count({ text: 'SALÁRIO' })).toBeGreaterThan(0)
    expect(count({ text: 'lúz' })).toBe(3)
    // The bank's merchant is searchable too.
    expect(count({ text: 'veneza' })).toBe(1)
    // So are the category and the tags, and the words come in any order.
    expect(count({ text: 'energia' })).toBe(3)
    expect(count({ text: 'trabalho' })).toBe(count({ text: 'salario' }))
    expect(count({ text: 'elétrica luz' })).toBe(3)
    expect(count({ text: 'luz veneza' })).toBe(0)
    expect(count({ text: 'valor' })).toBe(0)
    expect(count({ kind: 'transfer' })).toBe(3)
    expect(count({ accounts: ['nucc'] })).toBe(6)
    expect(count({ banks: ['btg'] })).toBe(12)
    expect(count({ category: 'g:Contas' })).toBe(6)
    expect(count({ category: 'cat-net' })).toBe(3)
    expect(count({ category: NO_CATEGORY })).toBe(
      searchOccurrences(months, base, ctx).filter((o) => o.landing.entry.categoryId === null)
        .length,
    )
    expect(count({ category: NO_CATEGORY })).toBeGreaterThan(0)
    expect(count({ budgetGroup: 'comfort' })).toBe(3)
    expect(count({ tag: 'trabalho' })).toBe(5)
    expect(count({ from: '2027-02-01', to: '2027-02-28' })).toBe(5)
    expect(count({ from: '2027-02-01' })).toBe(5)
    expect(count({ to: '2026-12-31' })).toBe(4)
  })

  it('sorts oldest first on request', () => {
    const asc = searchOccurrences(months, { ...base, sort: 'asc' }, ctx)
    const days = asc.map((o) => landingDay(o.landing))
    expect(days).toEqual([...days].sort())
  })

  it('filters by day and lists newest first', () => {
    const all = searchOccurrences(months, base, ctx)
    const days = all.map((o) => landingDay(o.landing))
    expect(days).toEqual([...days].sort().reverse())
    const one = searchOccurrences(months, { ...base, from: days[0] ?? '', to: days[0] ?? '' }, ctx)
    expect(one.length).toBeGreaterThan(0)
    expect(one.every((o) => landingDay(o.landing) === days[0])).toBe(true)
  })

  it('filters by paid status', () => {
    const payments = [
      { entryId: 'power', month: '2026-12', paidOn: '2026-12-15' },
      { entryId: 'salary', month: '2026-12', paidOn: '2026-12-20' },
    ]
    const paid = searchOccurrences(months, { ...base, status: 'paid' }, { ...ctx, payments })
    expect(paid.map((o) => [o.landing.entry.id, o.landing.month])).toEqual([
      ['salary', '2026-12'],
      ['power', '2026-12'],
    ])
    expect(
      searchOccurrences(months, { ...base, status: 'unpaid' }, { ...ctx, payments }),
    ).toHaveLength(15 - 2)
    expect(searchOccurrences(months, { ...base, status: 'paid' }, ctx)).toEqual([])
  })

  it('values a transfer inside the filtered accounts', () => {
    const toNubank = searchOccurrences(
      months,
      { ...base, kind: 'transfer', accounts: ['nucc'] },
      ctx,
    )
    expect(toNubank.every((o) => o.valueCents === 40000)).toBe(true)
    const unfiltered = searchOccurrences(months, { ...base, kind: 'transfer' }, ctx)
    expect(unfiltered.every((o) => o.valueCents === 0)).toBe(true)
  })
})

describe('activeFilters', () => {
  it('names a budget group without the space groups at hand', () => {
    const { budgetGroups: _unused, ...bare } = ctx
    expect(activeFilters({ ...base, budgetGroup: 'comfort' }, bare)).toHaveLength(1)
  })

  it('describes the filters in use', () => {
    expect(activeFilters(base, ctx)).toEqual([])
    const chips = activeFilters(
      {
        ...base,
        text: 'luz',
        kind: 'income',
        banks: ['nu'],
        category: 'g:Contas',
        budgetGroup: 'comfort',
        tag: 'x',
        status: 'paid',
      },
      ctx,
    )
    expect(chips.map((c) => c.label)).toEqual([
      '"luz"',
      'Entradas',
      'Nubank',
      'Contas',
      'Conforto',
      '#x',
      'Pagos',
    ])
    expect(activeFilters({ ...base, origin: 'bank' }, ctx).map((c) => c.key)).toEqual(['origin'])
    const more = activeFilters({ ...base, accounts: ['cc'], category: 'cat-net' }, ctx)
    expect(more.map((c) => c.label)).toEqual(['Conta', 'Internet'])
    expect(
      activeFilters({ ...base, banks: ['x'], category: 'x' }, ctx).map((c) => c.label),
    ).toEqual(['–', '–'])
    expect(activeFilters(unclassifiedMonthQuery('2026-12'), ctx).map((c) => c.label)).toEqual(
      expect.arrayContaining(['Entradas', 'Sem categoria']),
    )
  })
})

describe('bank and account multi-selects', () => {
  it('keep several banks, one account, or all but one bank', () => {
    const ids = (q: { banks?: string[]; accounts?: string[] }) =>
      searchAccountIds({ banks: [], accounts: [], ...q }, ctx.accounts)
    expect(ids({})).toBeNull()
    expect(ids({ banks: ['btg', 'nu'] })?.sort()).toEqual(ctx.accounts.map((a) => a.id).sort())
    expect(ids({ accounts: ['nucc'] })).toEqual(['nucc'])
    expect(ids({ banks: ['nu'] })).not.toContain('cc')
  })

  it('round-trip through the URL, reading old bank links', () => {
    const query = { ...EMPTY_SEARCH_QUERY, banks: ['nu', 'btg'], accounts: ['cc'] }
    const back = parseSearchParams(new URLSearchParams(searchParamsOf(query)))
    expect(back).toEqual(query)
    expect(searchParamsOf(query)).toBe('banco=nu%2Cbtg&conta=cc')
    const old = parseSearchParams(new URLSearchParams('conta=b:nu'))
    expect(old.banks).toEqual(['nu'])
    expect(old.accounts).toEqual([])
  })
})

describe('orderedRange', () => {
  it('ends a reversed period on its start and keeps the rest', () => {
    const q = { ...EMPTY_SEARCH_QUERY, from: '2027-02-10', to: '2027-02-01' }
    expect(orderedRange(q).to).toBe('2027-02-10')
    expect(orderedRange({ ...q, to: '' })).toEqual({ ...q, to: '' })
  })
})

describe('monthQuery', () => {
  it('filters every day of the month, nothing else', () => {
    expect(monthQuery('2027-02')).toEqual({
      ...EMPTY_SEARCH_QUERY,
      from: '2027-02-01',
      to: '2027-02-28',
    })
  })
})

describe('budgetGroupMonthQuery', () => {
  it('filters one budget group over every day of the month, nothing else', () => {
    expect(budgetGroupMonthQuery('essential', '2027-02')).toEqual({
      ...EMPTY_SEARCH_QUERY,
      budgetGroup: 'essential',
      from: '2027-02-01',
      to: '2027-02-28',
    })
  })
})

const at = (id: string, month: string, day: number) => ({
  landing: { entry: makeEntry({ id }), month, competence: month, day, amountCents: 0 },
  valueCents: 0,
})
const daysOf = (list: ReturnType<typeof searchOccurrences>) =>
  list.map((o) => landingDay(o.landing))

describe('ledgerSpan', () => {
  it('covers the first entry to the last landing, open series up to a horizon', () => {
    expect(ledgerSpan([], '2026-12')).toEqual({ from: '2026-12', to: '2026-12' })
    const once = makeEntry({ id: 'a', startMonth: '2025-03', recurrence: 'none' })
    const ended = makeEntry({ id: 'c', recurrence: 'monthly', endMonth: '2030-01' })
    const open = makeEntry({ id: 'd', recurrence: 'yearly', startMonth: '2026-01' })
    expect(ledgerSpan([once], '2026-12')).toEqual({ from: '2025-03', to: '2026-12' })
    expect(ledgerSpan([once, ended], '2026-12')).toEqual({ from: '2025-03', to: '2030-02' })
    expect(ledgerSpan([open], '2026-12')).toEqual({ from: '2026-01', to: '2027-12' })
    const farOpen = makeEntry({ id: 'e', recurrence: 'monthly', startMonth: '2030-06' })
    expect(ledgerSpan([farOpen], '2026-12').to).toBe('2030-06')
  })
})

describe('withNextOnly', () => {
  it('keeps the past and, ahead, the next occurrence of each entry', () => {
    const next = at('rent', '2027-01', 5)
    const list = [
      at('rent', '2027-02', 5),
      next,
      at('trip', '2026-12', 20),
      at('rent', '2026-12', 5),
      at('rent', '2026-11', 5),
    ]
    expect(daysOf(withNextOnly(list, '2026-12-15'))).toEqual([
      '2027-01-05',
      '2026-12-20',
      '2026-12-05',
      '2026-11-05',
    ])
    // Whatever the order of the list.
    expect(daysOf(withNextOnly([...list].reverse(), '2026-12-15'))).toEqual([
      '2026-11-05',
      '2026-12-05',
      '2026-12-20',
      '2027-01-05',
    ])
  })
})

describe('quickResults', () => {
  const past = ['2026-08', '2026-09', '2026-10', '2026-11'].map((m) => at('rent', m, 5))
  const ahead = [at('a', '2026-12', 20), at('b', '2027-01', 5), at('c', '2027-03', 1)]

  it('keeps room for the soonest ahead, newest first, up to the limit', () => {
    expect(daysOf(quickResults([...past, ...ahead], '2026-12-15', 4))).toEqual([
      '2027-01-05',
      '2026-12-20',
      '2026-11-05',
      '2026-10-05',
    ])
  })

  it('gives each side what the other leaves', () => {
    expect(quickResults(ahead, '2026-12-15', 4)).toHaveLength(3)
    expect(quickResults(past, '2026-12-15', 4)).toHaveLength(4)
  })
})
