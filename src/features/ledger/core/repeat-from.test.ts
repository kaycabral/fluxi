import { describe, expect, it } from 'vitest'
import { makeEntry } from './fixtures'
import { forecastOf, seriesFrom } from './repeat-from'
import type { Entry } from './types'

const real = (overrides: Partial<Entry> = {}) =>
  makeEntry({
    id: 'real',
    description: 'Provedor Norte',
    amountCents: -15000,
    startMonth: '2026-12',
    day: 18,
    recurrence: 'none',
    fromBank: true,
    ...overrides,
  })

const MONTHLY = { recurrence: 'monthly', repeatEvery: 1, monthBy: 'day', endMonth: null } as const

describe('seriesFrom', () => {
  it('is the transaction itself, repeated by the rule', () => {
    const bank = real({ categoryId: 'internet', merchantName: 'Norte' })
    expect(seriesFrom(bank, { ...MONTHLY, recurrence: 'yearly' })).toMatchObject({
      description: 'Provedor Norte',
      amountCents: bank.amountCents,
      categoryId: 'internet',
      startMonth: bank.startMonth,
      day: bank.day,
      recurrence: 'yearly',
      endMonth: null,
      fromBank: false,
      merchantName: null,
      repeatSource: 'marked',
    })
  })

  it('names a bare Pix after the other side, so the next one is recognized', () => {
    const pix = real({ description: 'Pix', counterpartyName: 'Maria Souza' })
    expect(seriesFrom(pix, MONTHLY).description).toBe('Maria Souza')
    expect(seriesFrom(real({ description: 'Pix' }), MONTHLY).description).toBe('Pix')
  })
})

describe('forecastOf', () => {
  const plan = (overrides: Partial<Entry> = {}) =>
    makeEntry({ id: 'plan', description: 'Norte', amountCents: -13000, ...overrides })
  const found = (...entries: Entry[]) =>
    forecastOf({ ...real(), ...MONTHLY }, entries, '2027-01')?.id ?? null

  it('finds the one with a name in common', () => {
    expect(found(plan({ id: 'other', description: 'Luz' }), plan())).toBe('plan')
  })

  it('leaves out what does not stand for it', () => {
    expect(found(plan({ endMonth: '2026-12' }))).toBeNull()
    expect(found(plan({ recurrence: 'yearly' }))).toBeNull()
    expect(found(plan({ fromBank: true }))).toBeNull()
    expect(found(plan({ kind: 'income', amountCents: 20000 }))).toBeNull()
    // Another bill of the same company.
    expect(found(plan({ amountCents: -7000 }))).toBeNull()
    expect(found(plan({ amountCents: -60000 }))).toBeNull()
  })
})
