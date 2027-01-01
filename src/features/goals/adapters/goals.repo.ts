import 'server-only'

import { rows } from '@/db'
import { isGoalKind, type Goal } from '@/features/goals/core/goals'
import type { Scope } from '@/features/ledger/adapters/scope-filter'
import { monthFromDate } from '@/features/ledger/core/month'
import { viewerDb } from '@/lib/db'
import { readBackend, type BackendRead } from '@cbrl/next/server'

/** The space's goals, in the user's order. */
export async function listGoals(scope: Scope): Promise<Goal[]> {
  const client = await viewerDb(scope.userId)
  const found = rows(
    await client
      .from('goals')
      .select('*')
      .eq('space_id', scope.spaceId)
      .order('sort')
      .order('created_at'),
  )
  return found.map((r) => ({
    id: r.id,
    name: r.name,
    kind: isGoalKind(r.kind) ? r.kind : 'purchase',
    budgetGroup: r.budget_group,
    targetCents: r.target_cents,
    targetMonth: r.target_month === null ? null : monthFromDate(r.target_month),
    monthlyCents: r.monthly_cents,
    initialCents: r.initial_cents,
    withdrawalBps: r.withdrawal_bps,
    accountId: r.account_id,
    startMonth: monthFromDate(r.start_month),
    sort: r.sort,
  }))
}

export function loadGoals(scope: Scope): Promise<BackendRead<Goal[]>> {
  return readBackend(() => listGoals(scope), { label: 'goals' })
}
