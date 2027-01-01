import { describe, expect, it } from 'vitest'
import {
  deleteMonthOf,
  describeOccurrenceChange,
  editEntryValues,
  isEmptyPatch,
  isNewRepetition,
  isOccurrenceEdit,
  isReversed,
  newEntryValues,
  occurrencePatchOf,
  signedAmountOf,
  valuesToFields,
  type EditTarget,
  type EntryFormValues,
} from './entry-form'
import { makeEntry, makeOverride } from './fixtures'
import { addKnownTag, addTag, normalizeTag, tagSuggestions, uniqueTags } from './tags'

const ACC = '11111111-1111-4111-8111-111111111111'
const ACC2 = '22222222-2222-4222-8222-222222222222'
const CAT = '33333333-3333-4333-8333-333333333333'

function values(overrides: Partial<EntryFormValues> = {}): EntryFormValues {
  return {
    ...newEntryValues({ date: '2026-12-10', accountId: ACC }),
    amount: '260',
    description: 'Luz',
    categoryId: CAT,
    budgetGroup: 'essential',
    ...overrides,
  }
}

describe('newEntryValues', () => {
  it('starts as an expense without a budget group', () => {
    expect(newEntryValues({ date: '2026-12-10', accountId: ACC })).toMatchObject({
      kind: 'expense',
      budgetGroup: '',
      recurrence: 'none',
    })
  })
})

const NOW = { series: null, today: '2026-12-28' }

describe('signed amounts', () => {
  it('signs the typed magnitude by kind, flipped by refund (never for a transfer)', () => {
    expect(signedAmountOf('income', false, 500)).toBe(500)
    expect(signedAmountOf('expense', false, 500)).toBe(-500)
    expect(signedAmountOf('expense', true, 500)).toBe(500)
    expect(signedAmountOf('income', true, 500)).toBe(-500)
    expect(signedAmountOf('transfer', true, 500)).toBe(-500)
    expect(Object.is(signedAmountOf('expense', false, 0), 0)).toBe(true)
    expect(isReversed('expense', 500)).toBe(true)
    expect(isReversed('expense', -500)).toBe(false)
    expect(isReversed('income', -500)).toBe(true)
    expect(isReversed('transfer', -500)).toBe(false)
  })

  it('stores a refund positive and loads it back checked, showing the magnitude', () => {
    const result = valuesToFields(values({ refund: true }))
    if (!result.ok) throw new Error(result.error)
    expect(result.fields.amountCents).toBe(26000)
    const refund = makeEntry({ amountCents: 26000, accountId: ACC })
    const target: EditTarget = { entry: refund, overrides: [], month: null }
    expect(editEntryValues(target, NOW)).toMatchObject({ amount: '260,00', refund: true })
    const expense = { ...target, entry: { ...refund, amountCents: -26000 } }
    expect(editEntryValues(expense, NOW)).toMatchObject({ amount: '260,00', refund: false })
  })

  it('names a refund change in the scope dialog by its sign', () => {
    const entry = makeEntry({ amountCents: -26000 })
    const target: EditTarget = { entry, overrides: [], month: '2026-12' }
    expect(describeOccurrenceChange(target, '2026-12', { amountCents: 26000 })).toBe(
      'Luz em dez/26: valor -R$ 260,00 → R$ 260,00',
    )
  })
})

describe('valuesToFields', () => {
  it('converts an expense', () => {
    const result = valuesToFields(
      values({ recurrence: 'monthly', endMonth: '2027-06', tags: ['casa'] }),
    )
    expect(result).toEqual({
      ok: true,
      fields: {
        kind: 'expense',
        description: 'Luz',
        amountCents: -26000,
        accountId: ACC,
        toAccountId: null,
        categoryId: CAT,
        budgetGroup: 'essential',
        tags: ['casa'],
        startMonth: '2026-12',
        day: 10,
        recurrence: 'monthly',
        repeatEvery: 1,
        monthBy: 'day',
        endMonth: '2027-06',
        subscription: false,
      },
    })
  })

  it('drops fields that do not apply to the kind or recurrence', () => {
    const income = valuesToFields(
      values({ kind: 'income', endMonth: '2027-01', toAccountId: ACC2 }),
    )
    expect(income.ok && income.fields).toMatchObject({
      budgetGroup: null,
      endMonth: null,
      toAccountId: null,
    })
    const transfer = valuesToFields(values({ kind: 'transfer', toAccountId: ACC2 }))
    expect(transfer.ok && transfer.fields).toMatchObject({
      categoryId: null,
      budgetGroup: null,
      toAccountId: ACC2,
    })
  })

  it('reports the first problem', () => {
    expect(valuesToFields(values({ amount: '' }))).toEqual({ ok: false, error: 'Informe o valor.' })
    expect(valuesToFields(values({ date: '' }))).toEqual({ ok: false, error: 'Informe a data.' })
    expect(valuesToFields(values({ accountId: '' }))).toEqual({
      ok: false,
      error: 'Escolha a conta.',
    })
    expect(valuesToFields(values({ description: ' ' }))).toEqual({
      ok: false,
      error: 'Informe a descrição.',
    })
    expect(valuesToFields(values({ kind: 'transfer' }))).toEqual({
      ok: false,
      error: 'Escolha a conta de destino.',
    })
  })
})

describe('editing', () => {
  const entry = makeEntry({
    id: 'e1',
    amountCents: -26000,
    day: 15,
    startMonth: '2026-09',
    tags: ['casa'],
    categoryId: CAT,
    accountId: ACC,
  })
  const target: EditTarget = {
    entry,
    overrides: [makeOverride({ month: '2026-12', amountCents: -30000 })],
    month: '2026-12',
  }

  it('loads the occurrence values', () => {
    expect(isOccurrenceEdit(target)).toBe(true)
    expect(isOccurrenceEdit(null)).toBe(false)
    expect(editEntryValues(target, NOW)).toMatchObject({
      amount: '300,00',
      date: '2026-12-15',
      tags: ['casa'],
      endMonth: '',
    })
    expect(editEntryValues({ ...target, month: null }, NOW)).toMatchObject({
      amount: '260,00',
      date: '2026-09-15',
    })
  })

  it('shows a series that is over as off, and a bank entry with the rule of its series', () => {
    const over: EditTarget = { ...target, entry: { ...entry, endMonth: '2026-12' } }
    expect(editEntryValues(over, NOW)).toMatchObject({
      recurrence: 'none',
      endMonth: '',
      subscription: false,
    })
    const same = editEntryValues(over, NOW)
    expect(isNewRepetition(over, same, NOW.today)).toBe(false)
    expect(isNewRepetition(over, { ...same, recurrence: 'monthly' }, NOW.today)).toBe(true)
    expect(isNewRepetition(target, same, NOW.today)).toBe(true)
    const once = { ...target, entry: { ...entry, recurrence: 'none' as const } }
    const series = { ...entry, recurrence: 'yearly' as const, subscription: true }
    expect(editEntryValues(once, { ...NOW, series })).toMatchObject({
      recurrence: 'yearly',
      subscription: true,
    })
  })

  it('asks how much of a series to delete, and nothing of a one-off', () => {
    expect(deleteMonthOf(target)).toBe('2026-12')
    expect(deleteMonthOf({ ...target, entry: { ...entry, recurrence: 'none' } })).toBeNull()
    expect(deleteMonthOf(null)).toBeNull()
  })

  it('detects the amount/day patch of the occurrence', () => {
    const fields = valuesToFields(values({ amount: '300', date: '2026-12-15' }))
    if (!fields.ok) throw new Error(fields.error)
    expect(isEmptyPatch(occurrencePatchOf(target, fields.fields))).toBe(true)
    const changed = valuesToFields(values({ amount: '350', date: '2026-12-20' }))
    if (!changed.ok) throw new Error(changed.error)
    expect(occurrencePatchOf(target, changed.fields)).toEqual({ amountCents: -35000, day: 20 })
    expect(describeOccurrenceChange(target, '2026-12', { amountCents: -35000, day: 20 })).toBe(
      'Luz em dez/26: valor R$ 300,00 → R$ 350,00, dia 15 → 20',
    )
    expect(occurrencePatchOf({ ...target, month: null }, changed.fields)).toEqual({})
  })
})

describe('helpers', () => {
  it('normalizes tags', () => {
    expect(normalizeTag(' #Viagem 2027 ')).toBe('viagem-2027')
    expect(addTag(['a'], 'B')).toEqual(['a', 'b'])
    expect(addTag(['a'], '#a')).toEqual(['a'])
    expect(addTag(['a'], '  ')).toEqual(['a'])
    // Accents and case do not make another tag, even one missing from the known ones.
    expect(addTag(['salario'], 'Salário')).toEqual(['salario'])
    expect(addKnownTag(['salario'], [], 'salário')).toEqual(['salario'])
    expect(uniqueTags(['salario', 'Salário', 'extra'])).toEqual(['salario', 'extra'])
  })

  it('suggests the tags in use that match the draft and are not chosen yet', () => {
    const known = ['casa', 'educação', 'viagem', 'viagem-2027']
    expect(tagSuggestions(known, [], '')).toEqual(known)
    expect(tagSuggestions(known, ['viagem'], '#Via')).toEqual(['viagem-2027'])
    expect(tagSuggestions(known, [], 'educacao')).toEqual(['educação'])
    expect(tagSuggestions(known, [], 'xyz')).toEqual([])
    expect(
      tagSuggestions(
        Array.from({ length: 20 }, (_, i) => `t${i}`),
        [],
        '',
      ),
    ).toHaveLength(8)
    expect(tagSuggestions(['Cabral Tecnologia'], [], 'cabral tec')).toEqual(['Cabral Tecnologia'])
  })

  it('reuses a tag in use spelled its own way instead of forking it', () => {
    const known = ['Cabral Tecnologia', 'educação']
    expect(addKnownTag([], known, 'Cabral Tecnologia')).toEqual(['Cabral Tecnologia'])
    expect(addKnownTag([], known, '#cabral tecnologia')).toEqual(['Cabral Tecnologia'])
    expect(addKnownTag([], known, 'Educacao')).toEqual(['educação'])
    expect(addKnownTag(['Cabral Tecnologia'], known, 'cabral-tecnologia')).toEqual([
      'Cabral Tecnologia',
    ])
    expect(addKnownTag([], known, 'Nova Tag')).toEqual(['nova-tag'])
    expect(addKnownTag([], known, '  ')).toEqual([])
  })
})

describe('valuesToFields · repetition rule', () => {
  it('keeps the interval and weekday rule only where they apply', () => {
    const fields = (patch: Partial<EntryFormValues>) => {
      const result = valuesToFields(values({ amount: '10', description: 'Luz', ...patch }))
      if (!result.ok) throw new Error(result.error)
      return result.fields
    }
    expect(fields({ recurrence: 'monthly', repeatEvery: 3, monthBy: 'weekday' })).toMatchObject({
      repeatEvery: 3,
      monthBy: 'weekday',
    })
    expect(fields({ recurrence: 'yearly', repeatEvery: 2, monthBy: 'weekday' })).toMatchObject({
      repeatEvery: 2,
      monthBy: 'day',
    })
    expect(fields({ recurrence: 'none', repeatEvery: 3, monthBy: 'weekday' })).toMatchObject({
      repeatEvery: 1,
      monthBy: 'day',
    })
  })
})
