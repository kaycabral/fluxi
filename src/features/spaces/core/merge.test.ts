import { describe, expect, it } from 'vitest'
import { mergeAccountsSchema } from './merge'

describe('mergeAccountsSchema', () => {
  it('takes the two accounts, both by id', () => {
    const input = {
      fromId: '00000000-0000-4000-8000-000000000001',
      intoId: '00000000-0000-4000-8000-000000000002',
    }
    expect(mergeAccountsSchema.parse(input)).toEqual(input)
    expect(mergeAccountsSchema.safeParse({ ...input, fromId: '' }).success).toBe(false)
    expect(mergeAccountsSchema.safeParse({ fromId: input.fromId }).success).toBe(false)
  })
})
