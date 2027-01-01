import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadBudgetVersions, loadLedgerSince } from '@/features/ledger/adapters/views'
import { BudgetView } from '@/features/ledger/ui/budget-view'
import { Main } from '@cbrl/design'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Orçamento — Fluxi' }

/** `/orcamento`: budget groups, budget versions and the monthly traffic light. */
export default async function BudgetPage() {
  await connection()
  const scope = await requirePainelScope()
  const today = await todayIso()
  const [data, versions] = await Promise.all([
    loadLedgerSince(scope, today.slice(0, 7), today),
    loadBudgetVersions(scope),
  ])

  return (
    <Main>
      {data.ok && versions.ok ? (
        <BudgetView
          key={scope.spaceId}
          data={data.data}
          versions={versions.data}
          today={today.slice(0, 7)}
        />
      ) : (
        <Unavailable />
      )}
    </Main>
  )
}
