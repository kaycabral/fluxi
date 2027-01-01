import { describe, expect, it } from 'vitest'
import { createdTypeFor, ledgerBalanceOf, linkFeedAccountSchema } from './mapping'

describe('feed account mapping', () => {
  it('gives a card a credit account and a bank account a checking one', () => {
    expect(createdTypeFor('CREDIT')).toBe('credit')
    expect(createdTypeFor('BANK')).toBe('checking')
  })

  it('holds a card bill as debt', () => {
    expect(ledgerBalanceOf('CREDIT', 30000)).toBe(-30000)
    expect(ledgerBalanceOf('BANK', 30000)).toBe(30000)
  })

  it('validates the bank account', () => {
    const feedAccountId = '00000000-0000-4000-8000-000000000001'
    expect(linkFeedAccountSchema.safeParse({ feedAccountId }).success).toBe(true)
    expect(linkFeedAccountSchema.safeParse({ feedAccountId: 'x' }).success).toBe(false)
  })
})
