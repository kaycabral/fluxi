import { expect, it } from 'vitest'
import { cardStatusOf, coveredFrom } from './feed'

it('starts 360 days before today, across years', () => {
  expect(coveredFrom('2026-11-25')).toBe('2025-11-30')
})

it('takes a shorter window', () => {
  expect(coveredFrom('2026-11-25', 35)).toBe('2026-10-21')
})

it('reads the status of a card, whatever its case', () => {
  expect(cardStatusOf(' ACTIVE ')).toBe('active')
  expect(cardStatusOf('Cancelled')).toBe('cancelled')
  expect(cardStatusOf('LOST')).toBeNull()
  expect(cardStatusOf(null)).toBeNull()
})
