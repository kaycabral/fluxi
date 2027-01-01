import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadAssets } from '@/features/assets/adapters/assets.repo'
import { NO_ASSETS } from '@/features/assets/core/assets'
import {
  loadBankHealth,
  loadBills,
  loadBudgetVersions,
  loadConnectedBanks,
  loadLedgerSince,
} from '@/features/ledger/adapters/views'
import { DashboardView } from '@/features/ledger/ui/dashboard/dashboard-view'
import { viewerTimeZone } from '@/lib/viewer-day'
import { Main } from '@cbrl/design'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Painel — Fluxi' }

/**
 * `/painel`: the dashboard, over the ledger from this month on (older months
 * follow behind the screen). The bills are a read of their own. Old calendar links (`/painel?modo=…`) go on to
 * `/transacoes` by a `next.config` redirect.
 */
export default async function DashboardPage() {
  await connection()
  const scope = await requirePainelScope()
  const [today, timeZone] = await Promise.all([todayIso(), viewerTimeZone()])
  const [data, bills, versions, connected, health, assets] = await Promise.all([
    loadLedgerSince(scope, today.slice(0, 7), today),
    loadBills(scope, today),
    loadBudgetVersions(scope),
    loadConnectedBanks(scope),
    loadBankHealth(scope, { now: new Date(), timeZone }),
    loadAssets(scope),
  ])

  return (
    <Main>
      {data.ok && versions.ok ? (
        <DashboardView
          key={scope.spaceId}
          data={data.data}
          bills={bills.ok ? bills.data : null}
          versions={versions.data}
          today={today}
          // Optional extra: the dashboard still renders without it.
          connectedBanks={connected.ok ? connected.data : []}
          bankHealth={health.ok ? health.data : {}}
          assets={assets.ok ? assets.data : NO_ASSETS}
          filtersOwner={`${scope.userId}:${scope.spaceId}`}
        />
      ) : (
        <Unavailable />
      )}
    </Main>
  )
}
