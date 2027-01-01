import 'server-only'

import { rows } from '@/db'
import { newBudgetGroupKey } from '@/features/ledger/core/budget'
import { monthToDate } from '@/features/ledger/core/month'
import type {
  BudgetVersionInput,
  CreateBudgetGroupInput,
  UpdateBudgetGroupInput,
} from '@/features/ledger/core/schemas'
import type { BudgetGroupKey } from '@/features/ledger/core/types'
import { isUniqueViolation } from '@cbrl/supabase'
import { randomInt } from 'node:crypto'
import { owned, type Scope } from './scope-filter'
import { db, fail, guarded, ok, type WriteResult } from './write-base'

/**
 * Write side of the budget: budget groups (created, renamed, recolored, archived) and
 * its versions. Every function takes the session `scope` (user + active
 * space) and filters by it; composite foreign keys refuse a budget group of
 * another space. Multi-row changes are RPCs (`remove_budget_group`,
 * `save_budget_version`, `delete_budget_version`), one transaction each.
 */

/** Create a budget group at the end of the list; it starts at 0% in every version. */
export async function createBudgetGroup(
  scope: Scope,
  input: CreateBudgetGroupInput,
): Promise<WriteResult & { key?: BudgetGroupKey }> {
  const client = await db(scope)
  const key = newBudgetGroupKey(() => randomInt(0, 1_000_000) / 1_000_000)
  const [last] = rows(
    await client
      .from('budget_groups')
      .select('sort')
      .eq('space_id', scope.spaceId)
      .order('sort', { ascending: false })
      .limit(1),
  )
  const { error } = await client.from('budget_groups').insert({
    ...owned(scope),
    key,
    name: input.name,
    color: input.color,
    sort: last === undefined ? 0 : last.sort + 1,
  })
  // The key is random: what repeats is the color.
  if (isUniqueViolation(error)) return fail('color_taken')
  if (error) throw error
  return { ok: true, key }
}

/** Rename, recolor, change the goal of, or restore a budget group. */
export async function updateBudgetGroup(
  scope: Scope,
  input: UpdateBudgetGroupInput,
): Promise<WriteResult> {
  const client = await db(scope)
  const updated = await client
    .from('budget_groups')
    .update({
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.color === undefined ? {} : { color: input.color }),
      ...(input.goal === undefined ? {} : { goal: input.goal }),
      ...(input.archived === false ? { archived_at: null } : {}),
    })
    .eq('space_id', scope.spaceId)
    .eq('key', input.key)
    .select('key')
  if (isUniqueViolation(updated.error)) return fail('color_taken')
  return rows(updated).length === 0 ? fail('not_found') : ok
}

export type RemoveBudgetGroupResult =
  { ok: true; outcome: 'deleted' | 'archived' } | { ok: false; reason: 'not_found' }

/**
 * Remove a budget group. One that entries or categories still point at is archived
 * (leaves the pickers, keeps its history and targets); an unused one is
 * deleted with its targets.
 */
export async function removeBudgetGroup(
  scope: Scope,
  key: BudgetGroupKey,
): Promise<RemoveBudgetGroupResult> {
  const client = await db(scope)
  const outcome = rows(
    await client.rpc('remove_budget_group', { p_space_id: scope.spaceId, p_key: key }),
  )
  if (outcome === 'archived' || outcome === 'deleted') return { ok: true, outcome }
  return { ok: false, reason: 'not_found' }
}

/**
 * Create a budget version (`id` null) or edit one: its start month and the
 * whole set of targets (budget groups left out are 0%). Refused past 100% or when
 * another version already starts in that month.
 */
export async function saveBudgetVersion(
  scope: Scope,
  input: BudgetVersionInput,
): Promise<WriteResult & { id?: string }> {
  const total = Object.values(input.targets).reduce((sum, bps) => sum + bps, 0)
  if (total > 10000) return fail('over_budget')
  const client = await db(scope)
  // `guarded`: a budget group of another space is `invalid_reference`, an RPC
  // refusal (`not_found`, `over_budget`) its reason.
  return guarded(async () => {
    const { data, error } = await client.rpc('save_budget_version', {
      p_space_id: scope.spaceId,
      p_starts_month: monthToDate(input.startsMonth),
      p_targets: input.targets,
      ...(input.id === null ? {} : { p_version_id: input.id }),
    })
    if (error) {
      if (isUniqueViolation(error)) return fail('duplicate_version')
      throw error
    }
    return { ok: true, id: data }
  })
}

/** Delete a budget version; the last one stays (the budget always has a version). */
export async function deleteBudgetVersion(scope: Scope, versionId: string): Promise<WriteResult> {
  const client = await db(scope)
  const outcome = rows(
    await client.rpc('delete_budget_version', {
      p_space_id: scope.spaceId,
      p_version_id: versionId,
    }),
  )
  if (outcome === 'not_found' || outcome === 'last_version') return fail(outcome)
  return ok
}
