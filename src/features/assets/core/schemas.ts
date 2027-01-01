import { idSchema } from '@/features/ledger/core/schemas'
import { z } from 'zod'

export const investmentGoalSchema = z.object({
  investmentId: idSchema,
  goalId: idSchema.nullable(),
})
