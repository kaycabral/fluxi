import { describe, expect, it } from 'vitest'
import { cardTrouble } from './status'

describe('cardTrouble', () => {
  it('names only what stops a card from working', () => {
    expect(cardTrouble('blocked')).toBe('Cartão bloqueado')
    expect(cardTrouble('cancelled')).toBe('Cartão cancelado')
    expect(cardTrouble('active')).toBeNull()
    expect(cardTrouble(null)).toBeNull()
  })
})
