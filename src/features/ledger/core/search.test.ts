import { describe, expect, it } from 'vitest'
import { makeEntry, salarySplit } from './fixtures'
import { monthRange } from './month'
import { projectMonths } from './projection'
import {
  activeFilters,
  budgetGroupMonthQuery,
  EMPTY_SEARCH_QUERY,
  landingBounds,
  landingDay,
  ledgerSpan,
  monthQuery,
  orderedRange,
  parseSearchParams,
  periodPresets,
  pickerRange,
  quickResults,
  searchAccountIds,
  searchOccurrences,
  searchParamsOf,
  searchWindow,
  splitAtToday,
  type SearchContext,
  type SearchQuery,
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
  description: 'Salário',
  amountCents: 1000000,
  accountId: 'cc',
  categoryId: 'cat-salary',
  budgetGroup: null,
  startMonth: '2026-12',
  tags: ['trabalho'],
})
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
  entries: [salary, power, net, transfer, loose],
  parts: salarySplit('salary'),
  overrides: [],
  accounts: [
    { id: 'cc', openingBalanceCents: 0 },
    { id: 'nucc', openingBalanceCents: 0 },
  ],
  months: monthRange('2026-12', '2027-02'),
})

const base = EMPTY_SEARCH_QUERY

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
      money: 'available' as const,
    }
    const search = searchParamsOf(query)
    expect(search).toBe(
      'q=luz+%26+g%C3%A1s&de=2027-01-05&ate=2027-03-31&grupo=essential&status=paid&dinheiro=available',
    )
    expect(parse(search)).toEqual(query)
  })

  it('drops bad params and orders a reversed period', () => {
    expect(parse('grupo=No+pe!&de=2027-13-01&tipo=expense&ordem=x')).toEqual({
      ...EMPTY_SEARCH_QUERY,
      kind: 'expense',
    })
    expect(parse('de=2027-05-10&ate=2027-01-01').to).toBe('2027-05-10')
  })
})

describe('ledgerSpan', () => {
  it('covers the first entry to the last landing, open series up to a horizon', () => {
    expect(ledgerSpan([], '2026-12')).toEqual({ from: '2026-12', to: '2026-12' })
    const once = makeEntry({ id: 'a', startMonth: '2025-03', recurrence: 'none' })
    const parcels = makeEntry({
      id: 'b',
      startMonth: '2026-10',
      recurrence: 'installments',
      installments: 24,
    })
    const ended = makeEntry({ id: 'c', recurrence: 'monthly', endMonth: '2030-01' })
    const open = makeEntry({ id: 'd', recurrence: 'yearly', startMonth: '2026-01' })
    expect(ledgerSpan([once], '2026-12')).toEqual({ from: '2025-03', to: '2026-12' })
    expect(ledgerSpan([once, parcels], '2026-12')).toEqual({ from: '2025-03', to: '2028-10' })
    expect(ledgerSpan([ended], '2026-12').to).toBe('2030-02')
    expect(ledgerSpan([open], '2026-12')).toEqual({ from: '2026-01', to: '2027-12' })
    const farOpen = makeEntry({ id: 'e', recurrence: 'monthly', startMonth: '2030-06' })
    expect(ledgerSpan([farOpen], '2026-12').to).toBe('2030-06')
  })

  it('stretches to any chosen day, past or future', () => {
    const span = { from: '2025-03', to: '2027-12' }
    expect(searchWindow(span, { from: '', to: '' })).toEqual(span)
    expect(searchWindow(span, { from: '2026-01-10', to: '2026-02-01' })).toEqual(span)
    expect(searchWindow(span, { from: '2020-01-01', to: '' }).from).toBe('2020-01')
    expect(searchWindow(span, { from: '', to: '2030-06-30' }).to).toBe('2030-06')
    expect(searchWindow(span, { from: '2030-01-01', to: '' }).to).toBe('2031-01')
  })

  it('finds the first and last day with an occurrence', () => {
    expect(landingBounds(months, { from: '2026-12', to: '2027-02' })).toEqual({
      first: '2026-12-15',
      last: '2027-02-20',
    })
    expect(landingBounds(months, { from: '2030-01', to: '2030-12' })).toBeNull()
  })

  it('offers only the years with occurrences in the pickers', () => {
    expect(pickerRange({ first: '2025-03-05', last: '2030-06-01' }, '2026-12-15')).toEqual({
      min: '2025-01-01',
      max: '2030-12-31',
    })
    expect(pickerRange(null, '2026-12-15')).toEqual({ min: '2026-01-01', max: '2026-12-31' })
  })

  it('labels the period chip', () => {
    const period = (from: string, to: string) =>
      activeFilters({ ...EMPTY_SEARCH_QUERY, from, to }, ctx)[0]?.label
    expect(period('2027-01-05', '')).toBe('Desde 05/01/27')
    expect(period('', '2027-01-05')).toBe('Até 05/01/27')
    expect(period('2027-01-05', '2027-01-05')).toBe('05/01/27')
    expect(period('2027-01-05', '2027-02-01')).toBe('05/01/27 a 01/02/27')
  })
})

describe('searchOccurrences', () => {
  it('lists occurrences (not series) with signed values', () => {
    const all = searchOccurrences(months, base, ctx)
    // Dec: 1 salary part (advance), power, net, transfer; Jan: 2 salary parts + 3 + loose; Feb: 2 + 3.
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
    expect(count({ kind: 'transfer' })).toBe(3)
    expect(count({ accounts: ['nucc'] })).toBe(6)
    expect(count({ banks: ['btg'] })).toBe(12)
    expect(count({ category: 'g:Contas' })).toBe(6)
    expect(count({ category: 'cat-net' })).toBe(3)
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
    expect(activeFilters({ ...base, sort: 'asc' }, ctx)).toEqual([
      { key: 'sort', label: 'Mais antigas primeiro' },
    ])
  })

  it('filters by day and lists newest first', () => {
    const all = searchOccurrences(months, base, ctx)
    const days = all.map((o) => landingDay(o.landing))
    expect(days).toEqual([...days].sort().reverse())
    const one = searchOccurrences(months, { ...base, from: days[0] ?? '', to: days[0] ?? '' }, ctx)
    expect(one.length).toBeGreaterThan(0)
    expect(one.every((o) => landingDay(o.landing) === days[0])).toBe(true)
  })

  it('filters by paid status (parts are paid separately)', () => {
    const payments = [
      { entryId: 'power', month: '2026-12', partId: null, paidOn: '2026-12-15' },
      { entryId: 'salary', month: '2026-12', partId: 'salary-a', paidOn: '2026-12-20' },
    ]
    const paid = searchOccurrences(months, { ...base, status: 'paid' }, { ...ctx, payments })
    expect(paid.map((o) => [o.landing.entry.id, o.landing.part?.id ?? null])).toEqual([
      ['salary', 'salary-a'],
      ['power', null],
    ])
    expect(
      searchOccurrences(months, { ...base, status: 'unpaid' }, { ...ctx, payments }),
    ).toHaveLength(15 - 2)
    expect(searchOccurrences(months, { ...base, status: 'paid' }, ctx)).toEqual([])
  })

  it('cuts the list at today: back from it, and soonest first after it', () => {
    const all = searchOccurrences(months, base, ctx)
    const { past, ahead } = splitAtToday(all, '2026-12-20')
    const days = (list: typeof all) => list.map((o) => landingDay(o.landing))
    expect(past.length + ahead.length).toBe(all.length)
    expect(days(past)[0]).toBe('2026-12-20')
    expect(days(past)).toEqual([...days(past)].sort().reverse())
    expect(days(ahead).every((d) => d > '2026-12-20')).toBe(true)
    expect(days(ahead)).toEqual([...days(ahead)].sort())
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

describe('searchOccurrences by money bucket', () => {
  const bucketCtx: SearchContext = {
    ...ctx,
    accounts: [
      { id: 'cc', bankId: 'btg', name: 'Conta', type: 'checking' },
      { id: 'va', bankId: 'btg', name: 'VA', type: 'benefit' },
    ],
  }
  const bucketMonths = projectMonths({
    entries: [
      makeEntry({ id: 'rent', description: 'Aluguel', amountCents: -200000, accountId: 'cc' }),
      makeEntry({
        id: 'voucher',
        kind: 'income',
        budgetGroup: null,
        accountId: 'va',
        amountCents: 90000,
      }),
      makeEntry({ id: 'market', description: 'Mercado', accountId: 'va', amountCents: -30000 }),
      makeEntry({
        id: 'top-up',
        kind: 'transfer',
        budgetGroup: null,
        accountId: 'cc',
        toAccountId: 'va',
        amountCents: -10000,
      }),
    ],
    parts: [],
    overrides: [],
    accounts: [
      { id: 'cc', openingBalanceCents: 0 },
      { id: 'va', openingBalanceCents: 0 },
    ],
    months: ['2026-12'],
  })
  const query = EMPTY_SEARCH_QUERY
  const run = (money: SearchQuery['money'], accounts: string[] = []) =>
    searchOccurrences(bucketMonths, { ...query, money, accounts }, bucketCtx).map((o) => [
      o.landing.entry.id,
      o.valueCents,
    ])

  it('lists everything with Tudo, benefit spending included in category totals', () => {
    expect(run('')).toEqual([
      ['voucher', 90000],
      ['rent', -200000],
      ['market', -30000],
      ['top-up', 0],
    ])
  })

  it('narrows to a bucket and values cross-bucket transfers inside it', () => {
    expect(run('available')).toEqual([
      ['rent', -200000],
      ['top-up', -10000],
    ])
    expect(run('benefit')).toEqual([
      ['voucher', 90000],
      ['market', -30000],
      ['top-up', 10000],
    ])
  })

  it('intersects the bucket with the account filter', () => {
    expect(
      searchAccountIds({ banks: ['btg'], accounts: [], money: 'benefit' }, bucketCtx.accounts),
    ).toEqual(['va'])
    expect(searchAccountIds({ banks: [], accounts: [], money: '' }, bucketCtx.accounts)).toBeNull()
    expect(run('available', ['va'])).toEqual([])
  })

  it('shows the bucket as a filter chip', () => {
    expect(activeFilters({ ...query, money: 'benefit' }, bucketCtx)).toEqual([
      { key: 'money', label: 'Benefícios' },
    ])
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
    const more = activeFilters({ ...base, accounts: ['cc'], category: 'cat-net' }, ctx)
    expect(more.map((c) => c.label)).toEqual(['Conta', 'Internet'])
    expect(
      activeFilters({ ...base, banks: ['x'], category: 'x' }, ctx).map((c) => c.label),
    ).toEqual(['–', '–'])
  })
})

describe('bank and account multi-selects', () => {
  it('keep several banks, one account, or all but one bank', () => {
    const ids = (q: { banks?: string[]; accounts?: string[] }) =>
      searchAccountIds({ banks: [], accounts: [], money: '', ...q }, ctx.accounts)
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

describe('periodPresets', () => {
  it('spans whole months and the year around today', () => {
    expect(periodPresets('2026-03-15')).toEqual([
      { key: 'this_month', label: 'Este mês', from: '2026-03-01', to: '2026-03-31' },
      { key: 'last_month', label: 'Mês passado', from: '2026-02-01', to: '2026-02-28' },
      { key: 'last_3_months', label: 'Últimos 3 meses', from: '2026-01-01', to: '2026-03-31' },
      { key: 'this_year', label: 'Este ano', from: '2026-01-01', to: '2026-12-31' },
    ])
  })

  it('crosses the year in January', () => {
    expect(periodPresets('2026-01-10')[1]).toMatchObject({ from: '2025-12-01', to: '2025-12-31' })
  })
})

describe('quickResults', () => {
  const at = (month: string, day: number) => ({
    landing: { entry: makeEntry({}), month, competence: month, day, amountCents: 0, part: null },
    valueCents: 0,
  })
  it('lists the latest up to today, then the soonest ahead, up to the limit', () => {
    const list = [
      at('2026-10', 5),
      at('2026-12', 20),
      at('2026-12', 1),
      at('2027-01', 5),
      at('2027-03', 1),
    ]
    const days = quickResults(list, '2026-12-15', 4).map((o) => landingDay(o.landing))
    expect(days).toEqual(['2026-12-01', '2026-10-05', '2026-12-20', '2027-01-05'])
  })
})
