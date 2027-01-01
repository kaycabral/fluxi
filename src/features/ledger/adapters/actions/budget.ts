'use server'

import { budget } from '@/features/ledger/adapters/organize.use-cases'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { asViewer } from '@/features/spaces/adapters/as-viewer'

/**
 * Budget actions called from the "Grupos do orçamento" card: inline budget group CRUD and
 * the budget versions. Inputs are re-validated here; `scope` always comes
 * from the session.
 */

export async function createBudgetGroupAction(input: unknown): Promise<ActionResult> {
  return asViewer(budget.createGroup, input)
}

export async function updateBudgetGroupAction(input: unknown): Promise<ActionResult> {
  return asViewer(budget.updateGroup, input)
}

/** `archived: true` when the budget group had history and was archived instead of deleted. */
export async function removeBudgetGroupAction(
  input: unknown,
): Promise<ActionResult & { archived?: boolean }> {
  return asViewer(budget.removeGroup, input)
}

export async function saveBudgetVersionAction(input: unknown): Promise<ActionResult> {
  return asViewer(budget.saveVersion, input)
}

export async function deleteBudgetVersionAction(input: unknown): Promise<ActionResult> {
  return asViewer(budget.deleteVersion, input)
}
