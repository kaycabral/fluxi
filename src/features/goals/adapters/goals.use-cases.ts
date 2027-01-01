import 'server-only'

import { goalInputSchema } from '@/features/goals/core/schemas'
import { write } from '@/features/ledger/adapters/use-case'
import { monthFromDate } from '@/features/ledger/core/month'
import { idSchema } from '@/features/ledger/core/schemas'
import { deleteGoal, saveGoal } from './goals.write'

export const goals = {
  save: write(goalInputSchema, ({ scope, today }, input) =>
    saveGoal(scope, input, monthFromDate(today)),
  ),
  delete: write(idSchema, ({ scope }, id) => deleteGoal(scope, id)),
}
