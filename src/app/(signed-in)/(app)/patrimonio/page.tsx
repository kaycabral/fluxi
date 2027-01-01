import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadAssets } from '@/features/assets/adapters/assets.repo'
import { AssetsView } from '@/features/assets/ui/assets-view'
import { loadGoals } from '@/features/goals/adapters/goals.repo'
import { loadLedgerSince } from '@/features/ledger/adapters/views'
import { Main } from '@cbrl/design'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Patrimônio — Fluxi' }

/** `/patrimonio`: what one owns and owes, over the accounts, the investments and the loans. */
export default async function AssetsPage() {
  await connection()
  const scope = await requirePainelScope()
  const today = await todayIso()
  const [data, assets, goals] = await Promise.all([
    loadLedgerSince(scope, today.slice(0, 7), today),
    loadAssets(scope),
    loadGoals(scope),
  ])

  return (
    <Main>
      {data.ok && assets.ok && goals.ok ? (
        <AssetsView data={data.data} assets={assets.data} goals={goals.data} today={today} />
      ) : (
        <Unavailable />
      )}
    </Main>
  )
}
