import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { bankRefreshAvailableAt } from '@/features/bank-feed/adapters/refresh.repo'
import {
  loadBankHealth,
  loadBudgetVersions,
  loadConnectedBanks,
  loadLedgerData,
} from '@/features/ledger/adapters/views'
import { DashboardView } from '@/features/ledger/ui/dashboard/dashboard-view'
import { Main } from '@cbrl/design'
import { readBackend } from '@cbrl/next/server'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Painel — Fluxi' }

/** Every month the database can hold: the traffic light walks any month without a round trip. */
const ALL_TIME = { from: '1900-01', to: '9999-12' }

/**
 * `/painel`: the dashboard. Old calendar links (`/painel?modo=…`) go on to
 * `/calendario` by a `next.config` redirect.
 */
export default async function DashboardPage() {
  await connection()
  const scope = await requirePainelScope()
  const [data, versions, connected, health, refreshAt] = await Promise.all([
    loadLedgerData(scope, ALL_TIME, todayIso()),
    loadBudgetVersions(scope),
    loadConnectedBanks(scope),
    loadBankHealth(scope, new Date()),
    readBackend(() => bankRefreshAvailableAt(scope.userId), { label: 'bank refresh' }),
  ])

  return (
    <Main>
      {data.ok && versions.ok ? (
        <DashboardView
          data={data.data}
          versions={versions.data}
          today={todayIso()}
          // Optional extra: the dashboard still renders without it.
          connectedBanks={connected.ok ? connected.data : []}
          bankHealth={health.ok ? health.data : {}}
          refreshAvailableAt={refreshAt.ok ? refreshAt.data : null}
        />
      ) : (
        <Unavailable />
      )}
    </Main>
  )
}
