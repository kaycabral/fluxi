import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadAssets } from '@/features/assets/adapters/assets.repo'
import { loadGoals } from '@/features/goals/adapters/goals.repo'
import { GoalsView } from '@/features/goals/ui/goals-view'
import { loadBudgetVersions, loadLedgerData } from '@/features/ledger/adapters/views'
import { Main } from '@cbrl/design'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Objetivos — Fluxi' }

/** `/objetivos`: goals as slices of the `minimum` budget groups (Investimento, Metas). */
export default async function GoalsPage() {
  await connection()
  const scope = await requirePainelScope()
  const today = await todayIso()
  const month = today.slice(0, 7)
  const [data, versions, goals, assets] = await Promise.all([
    loadLedgerData(scope, { from: month, to: month }, today),
    loadBudgetVersions(scope),
    loadGoals(scope),
    loadAssets(scope),
  ])

  return (
    <Main>
      {data.ok && versions.ok && goals.ok && assets.ok ? (
        <GoalsView
          data={data.data}
          versions={versions.data}
          goals={goals.data}
          investments={assets.data.investments}
          today={month}
        />
      ) : (
        <Unavailable />
      )}
    </Main>
  )
}
