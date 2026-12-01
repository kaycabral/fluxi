import 'server-only'

import { rows } from '@/db'
import type { GoalInput } from '@/features/goals/core/schemas'
import { owned, type Scope } from '@/features/ledger/adapters/scope-filter'
import { db, fail, guarded, ok, type WriteResult } from '@/features/ledger/adapters/write-base'
import { monthToDate } from '@/features/ledger/core/month'

/**
 * Write side of the goals. Composite foreign keys refuse a budget group or an
 * account of another space (`invalid_reference`).
 */

function columns(input: GoalInput) {
  return {
    name: input.name,
    kind: input.kind,
    budget_group: input.budgetGroup,
    target_cents: input.targetCents,
    target_month: input.targetMonth === null ? null : monthToDate(input.targetMonth),
    monthly_cents: input.monthlyCents,
    initial_cents: input.initialCents,
    withdrawal_bps: input.withdrawalBps,
    account_id: input.accountId,
  }
}

/** Create (`id` null; the envelope starts in `currentMonth`) or edit a goal. */
export async function saveGoal(
  scope: Scope,
  input: GoalInput,
  currentMonth: string,
): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    if (input.id === null) {
      const [last] = rows(
        await client
          .from('goals')
          .select('sort')
          .eq('space_id', scope.spaceId)
          .order('sort', { ascending: false })
          .limit(1),
      )
      const { error } = await client.from('goals').insert({
        ...owned(scope),
        ...columns(input),
        start_month: monthToDate(currentMonth),
        sort: last === undefined ? 0 : last.sort + 1,
      })
      if (error) throw error
      return ok
    }
    const updated = rows(
      await client
        .from('goals')
        .update(columns(input))
        .eq('space_id', scope.spaceId)
        .eq('id', input.id)
        .select('id'),
    )
    return updated.length === 0 ? fail('not_found') : ok
  })
}

export async function deleteGoal(scope: Scope, id: string): Promise<WriteResult> {
  const client = await db(scope)
  const removed = rows(
    await client.from('goals').delete().eq('space_id', scope.spaceId).eq('id', id).select('id'),
  )
  return removed.length === 0 ? fail('not_found') : ok
}
