import { describe, expect, it } from 'vitest'
import { budgetGroupDot } from './labels'

describe('budgetGroupDot', () => {
  it('mutes an unknown or missing budget group', () => {
    expect(budgetGroupDot(null, [])).toBe('bg-muted-foreground/40')
    expect(budgetGroupDot('gone', [])).toBe('bg-muted-foreground/40')
  })
})
