import { describe, expect, it } from 'vitest'
import { isBudgetGroupColor, OFFERED_GROUP_COLORS } from './types'

describe('isBudgetGroupColor', () => {
  it('accepts every offered color and rejects an unknown one', () => {
    expect(OFFERED_GROUP_COLORS.every(isBudgetGroupColor)).toBe(true)
    expect(isBudgetGroupColor('chartreuse')).toBe(false)
  })
})
