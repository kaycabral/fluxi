import 'server-only'

import { investmentGoalSchema } from '@/features/assets/core/schemas'
import { write } from '@/features/ledger/adapters/use-case'
import { setInvestmentGoal } from './assets.write'

export const investments = {
  /** Links an investment to a goal. */
  setGoal: write(investmentGoalSchema, ({ scope }, input) => setInvestmentGoal(scope, input)),
}
