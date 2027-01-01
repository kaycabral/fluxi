import { describe, expect, it } from 'vitest'
import { investmentGoalSchema } from './schemas'

describe('investmentGoalSchema', () => {
  const investmentId = '00000000-0000-4000-8000-0000000000d1'

  it('takes a goal or none, and only ids', () => {
    expect(investmentGoalSchema.safeParse({ investmentId, goalId: null }).success).toBe(true)
    expect(investmentGoalSchema.safeParse({ investmentId, goalId: investmentId }).success).toBe(
      true,
    )
    expect(investmentGoalSchema.safeParse({ investmentId, goalId: 'x' }).success).toBe(false)
    expect(investmentGoalSchema.safeParse({ investmentId }).success).toBe(false)
  })
})
