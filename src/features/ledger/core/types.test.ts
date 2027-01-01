import { describe, expect, it } from 'vitest'
import { counterpartyInfo, counterpartyOf } from './counterparty'
import { GROUP_COLORS, isBudgetGroupColor } from './types'

describe('isBudgetGroupColor', () => {
  it('accepts every offered color and rejects an unknown one', () => {
    expect(GROUP_COLORS.every(isBudgetGroupColor)).toBe(true)
    expect(isBudgetGroupColor('chartreuse')).toBe(false)
    // Money in, a transfer, no group: taken in every list.
    for (const color of ['emerald', 'blue', 'slate']) expect(isBudgetGroupColor(color)).toBe(false)
  })
})

describe('counterpartyOf / counterpartyInfo', () => {
  it('prefers the merchant, then the transfer side named by direction', () => {
    const merchant = { merchantName: 'Padaria', counterpartyName: 'Maria', amountCents: -100 }
    expect(counterpartyOf(merchant)).toBe('Padaria')
    expect(counterpartyInfo(merchant)).toEqual({ label: 'Estabelecimento', text: 'Padaria' })
    const pix = { merchantName: null, counterpartyName: 'Maria', amountCents: -100 }
    expect(counterpartyOf(pix)).toBe('Maria')
    expect(counterpartyInfo(pix)).toEqual({ label: 'Para', text: 'Maria' })
    expect(counterpartyInfo({ ...pix, amountCents: 100 })?.label).toBe('De')
    const none = { merchantName: null, amountCents: 100 }
    expect(counterpartyOf(none)).toBeNull()
    expect(counterpartyInfo(none)).toBeNull()
  })

  it('shows the document with the name, or alone when the bank sent no name', () => {
    const text = (counterpartyDocument: string, counterpartyName: string | null = null) =>
      counterpartyInfo({
        merchantName: null,
        counterpartyName,
        counterpartyDocument,
        amountCents: -1,
      })?.text
    expect(text('12345678909', 'Maria')).toBe('Maria · CPF 123.456.789-09')
    expect(text('12.345.678/0001-90')).toBe('CNPJ 12.345.678/0001-90')
    expect(text('***.456.789-**')).toBe('***.456.789-**')
  })
})
