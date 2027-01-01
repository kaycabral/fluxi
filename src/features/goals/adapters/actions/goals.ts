'use server'

import { goals } from '@/features/goals/adapters/goals.use-cases'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { asViewer } from '@/features/spaces/adapters/as-viewer'

/** Goal actions of `/objetivos`. Inputs are re-validated; the scope comes from the session. */

export async function saveGoalAction(input: unknown): Promise<ActionResult> {
  return asViewer(goals.save, input)
}

export async function deleteGoalAction(id: unknown): Promise<ActionResult> {
  return asViewer(goals.delete, id)
}
