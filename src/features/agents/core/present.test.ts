import { makeEntry } from '@/features/ledger/core/fixtures'
import type { LedgerData } from '@/features/ledger/core/view'
import { describe, expect, it } from 'vitest'
import {
  accountName,
  centsOf,
  percentOf,
  pick,
  pickAccount,
  pickCategory,
  presentLanding,
  reais,
  reaisOrNull,
} from './present'

it('speaks in reais, never in cents', () => {
  expect(reais(-8050)).toBe(-80.5)
  expect(reaisOrNull(null)).toBeNull()
  expect(reaisOrNull(100)).toBe(1)
  // 19.99 * 100 is not a whole number in floating point.
  expect(centsOf(19.99)).toBe(1999)
  expect(percentOf(0.1234)).toBe(12.3)
})

describe('pick', () => {
  const items = [
    { id: 'a1', name: 'Banco Um · Corrente' },
    { id: 'a2', name: 'Banco Dois · Corrente' },
    { id: 'a3', name: 'Poupança' },
  ]
  const options = { what: 'Conta', nameOf: (i: { name: string }) => i.name }

  it('takes an id, a name as people write it or part of one', () => {
    expect(pick(items, 'a2', options).id).toBe('a2')
    expect(pick(items, 'poupanca', options).id).toBe('a3')
    expect(pick(items, 'banco dois', options).id).toBe('a2')
  })

  it('takes words of a name, in any order and without what only separates them', () => {
    expect(pick(items, 'banco um corrente', options).id).toBe('a1')
    expect(pick(items, 'Corrente Dois', options).id).toBe('a2')
    expect(() => pick(items, 'banco corrente', options)).toThrow('mais de um')
    // Words start as said: "um" is not in "Algum".
    expect(() => pick([{ id: 'x', name: 'Algum Banco' }], 'banco um', options)).toThrow('nada')
  })

  it('never takes nothing for a name, even with a single item', () => {
    for (const blank of ['', '  ', '·'])
      expect(() => pick([{ id: 'x', name: 'Única' }], blank, options)).toThrow('nada corresponde')
  })

  it('says when there are more choices than it lists', () => {
    const many = Array.from({ length: 42 }, (_, i) => ({ id: `i${i}`, name: `Item ${i}` }))
    expect(() => pick(many, 'outro', options)).toThrow('e mais 2, em list_references')
  })

  it('asks back when it is not one', () => {
    expect(() => pick(items, 'corrente', options)).toThrow('mais de um corresponde a "corrente"')
    expect(() => pick(items, 'outro', options)).toThrow('Poupança (a3)')
    expect(() => pick([], 'x', options)).toThrow('nenhuma')
  })
})

const DATA: LedgerData = {
  banks: [{ id: 'b', name: 'Banco Um', sort: 0, archived: false }],
  accounts: [
    {
      id: 'acc',
      bankId: 'b',
      name: 'Corrente',
      type: 'checking',
      openingBalanceCents: 0,
      archived: false,
    },
  ],
  categories: [
    {
      id: 'cat',
      groupName: 'Alimentação',
      name: 'Supermercado',
      defaultBudgetGroup: null,
      archived: false,
      emoji: null,
    },
  ],
  budgetGroups: [
    { key: 'g', name: 'Essencial', color: 'violet', goal: 'limit', sort: 0, archived: false },
  ],
  entries: [],
  overrides: [],
  payments: [],
  feed: { connectedAccountIds: [], today: '2026-12-15' },
}

describe('accounts and categories', () => {
  const category = (id: string, groupName: string, name: string) => ({
    id,
    groupName,
    name,
    defaultBudgetGroup: null,
    archived: false,
    emoji: null,
  })
  const categories = [
    category('net', 'Contas', 'Internet'),
    category('other', 'Contas', 'Outras contas'),
    category('food', 'Alimentação', 'Supermercado'),
  ]

  it('takes a category as the answers write it, or by its own name', () => {
    expect(pickCategory(categories, 'Contas · Internet').id).toBe('net')
    expect(pickCategory(categories, 'internet').id).toBe('net')
    expect(pickCategory(categories, 'alimentacao supermercado').id).toBe('food')
    // Its own name wins over the group of others.
    expect(pickCategory(categories, 'contas').id).toBe('other')
  })

  it('takes an account by its bank and its name', () => {
    expect(pickAccount(DATA.accounts, 'corrente banco um', DATA).id).toBe('acc')
  })
})

describe('presentLanding', () => {
  const landing = {
    month: '2026-12',
    competence: '2026-12',
    day: 10,
    amountCents: -8050,
  }

  it('names what the domain keeps as ids', () => {
    const entry = makeEntry({
      accountId: 'acc',
      categoryId: 'cat',
      budgetGroup: 'g',
      merchantName: 'Mercado do Bairro',
      fromBank: true,
    })
    expect(presentLanding({ entry, ...landing }, DATA, {})).toMatchObject({
      occurrence: '2026-12',
      date: '2026-12-10',
      amount: -80.5,
      account: 'Banco Um · Corrente',
      to_account: null,
      category: 'Alimentação · Supermercado',
      budget_group: 'Essencial',
      origin: 'bank',
      status: 'overdue',
    })
  })

  it('says how often it repeats, in the words that create it', () => {
    const shown = (patch: Parameters<typeof makeEntry>[0], series = {}) =>
      presentLanding({ entry: makeEntry(patch), ...landing }, DATA, series)
    expect(shown({ recurrence: 'none' })).toMatchObject({
      repeats: 'no',
      repeats_every: null,
      subscription: false,
    })
    expect(shown({ recurrence: 'yearly', subscription: true })).toMatchObject({
      repeats: 'yearly',
      repeats_every: 1,
      subscription: true,
    })
    // The bank's, by the series it belongs to.
    const series = makeEntry({ recurrence: 'monthly', repeatEvery: 2 })
    expect(
      shown({ recurrence: 'none', seriesId: 's' }, { s: { ...series, subscription: false } }),
    ).toMatchObject({ repeats: 'monthly', repeats_every: 2, subscription: false })
  })

  it('leaves out what it does not know, and never says a document', () => {
    const entry = makeEntry({ accountId: 'gone', counterpartyDocument: '12345678901' })
    const shown = presentLanding({ entry, ...landing }, DATA, {})
    expect(shown).toMatchObject({ account: null, category: null, budget_group: null })
    expect(shown.origin).toBe('manual')
    expect(JSON.stringify(shown)).not.toContain('12345678901')
  })

  it('calls an account of no known bank by its own name', () => {
    expect(accountName({ name: 'Carteira', bankId: 'x' }, DATA)).toBe('Carteira')
  })
})
