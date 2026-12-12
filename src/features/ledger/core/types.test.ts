import { describe, expect, it } from 'vitest'
import {
  counterpartyLabel,
  counterpartyOf,
  isBudgetGroupColor,
  OFFERED_GROUP_COLORS,
} from './types'

describe('isBudgetGroupColor', () => {
  it('accepts every offered color and rejects an unknown one', () => {
    expect(OFFERED_GROUP_COLORS.every(isBudgetGroupColor)).toBe(true)
    expect(isBudgetGroupColor('chartreuse')).toBe(false)
  })
})

describe('counterpartyOf / counterpartyLabel', () => {
  it('prefers the merchant, then the transfer side named by direction', () => {
    const merchant = { merchantName: 'Padaria', counterpartyName: 'Maria', amountCents: -100 }
    expect(counterpartyOf(merchant)).toBe('Padaria')
    expect(counterpartyLabel(merchant)).toBe('Estabelecimento')
    const pix = { merchantName: null, counterpartyName: 'Maria', amountCents: -100 }
    expect(counterpartyOf(pix)).toBe('Maria')
    expect(counterpartyLabel(pix)).toBe('Para')
    expect(counterpartyLabel({ ...pix, amountCents: 100 })).toBe('De')
    const none = { merchantName: null, amountCents: 100 }
    expect(counterpartyOf(none)).toBeNull()
    expect(counterpartyLabel(none)).toBeNull()
  })
})
