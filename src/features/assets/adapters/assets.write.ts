import 'server-only'

import { rows } from '@/db'
import type { Scope } from '@/features/ledger/adapters/scope-filter'
import { db, fail, guarded, ok, type WriteResult } from '@/features/ledger/adapters/write-base'

/** Which goal an investment is for (null = none); the only thing of it the user writes. */
export function setInvestmentGoal(
  scope: Scope,
  { investmentId, goalId }: { investmentId: string; goalId: string | null },
): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const changed = rows(
      await client
        .from('bank_investments')
        .update({ goal_id: goalId })
        .eq('space_id', scope.spaceId)
        .eq('id', investmentId)
        .select('id'),
    )
    return changed.length === 0 ? fail('not_found') : ok
  })
}
