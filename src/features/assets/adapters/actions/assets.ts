'use server'

import { investments } from '@/features/assets/adapters/assets.use-cases'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { asViewer } from '@/features/spaces/adapters/as-viewer'

/** Links an investment to a goal. The input is re-validated; the scope comes from the session. */
export async function setInvestmentGoalAction(input: unknown): Promise<ActionResult> {
  return asViewer(investments.setGoal, input)
}
