import { addMonths, monthToDate, type Month } from '@/features/ledger/core/month'
import type { Scope } from '@/features/spaces/core/space'
import { rows, type FluxiClient } from './client'

/**
 * Demo goals for the LOCAL dev user: one per kind, so "Objetivos" opens alive.
 * Gives "Metas" 10% of the latest budget version (taken from "Conforto") when
 * it has none. Callers seed only while the user has no goals. Local dev only.
 */
export async function seedDemoGoals(db: FluxiClient, scope: Scope, start: Month): Promise<void> {
  const owner = { user_id: scope.userId, space_id: scope.spaceId }
  const [version] = rows(
    await db
      .from('budget_versions')
      .select('id')
      .eq('space_id', scope.spaceId)
      .order('starts_month', { ascending: false })
      .limit(1),
  )
  if (version !== undefined) await shareForMetas(db, version.id, owner)

  const goal = { ...owner, start_month: monthToDate(start), withdrawal_bps: 400 }
  rows(
    await db
      .from('goals')
      .insert([
        {
          ...goal,
          name: 'Reserva de emergência',
          kind: 'emergency',
          budget_group: 'investment',
          monthly_cents: 150_000,
          initial_cents: 2_000_000,
          sort: 0,
        },
        {
          ...goal,
          name: 'Independência financeira',
          kind: 'independence',
          budget_group: 'investment',
          initial_cents: 8_000_000,
          sort: 1,
        },
        {
          ...goal,
          name: 'Viagem anual',
          kind: 'recurring',
          budget_group: 'goals',
          target_cents: 1_200_000,
          target_month: monthToDate(addMonths(start, 5)),
          monthly_cents: 120_000,
          initial_cents: 400_000,
          sort: 2,
        },
        {
          ...goal,
          name: 'Carro',
          kind: 'purchase',
          budget_group: 'goals',
          target_cents: 9_000_000,
          target_month: monthToDate(addMonths(start, 36)),
          monthly_cents: 100_000,
          initial_cents: 1_500_000,
          sort: 3,
        },
      ])
      .select('id'),
  )
}

async function shareForMetas(
  db: FluxiClient,
  versionId: string,
  owner: { user_id: string; space_id: string },
): Promise<void> {
  const targets = rows(
    await db.from('budget_group_targets').select('*').eq('version_id', versionId),
  )
  const comfort = targets.find((t) => t.budget_group === 'comfort')
  if (targets.some((t) => t.budget_group === 'goals') || comfort === undefined) return
  if (comfort.target_bps < 1000) return
  const { error } = await db
    .from('budget_group_targets')
    .update({ target_bps: comfort.target_bps - 1000 })
    .eq('version_id', versionId)
    .eq('budget_group', 'comfort')
  if (error) throw error
  rows(
    await db
      .from('budget_group_targets')
      .insert({ version_id: versionId, ...owner, budget_group: 'goals', target_bps: 1000 })
      .select('version_id'),
  )
}
