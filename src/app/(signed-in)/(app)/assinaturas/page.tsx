import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadLedgerSince } from '@/features/ledger/adapters/views'
import { SubscriptionsView } from '@/features/ledger/ui/subscriptions-view'
import { Main } from '@cbrl/design'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Assinaturas — Fluxi' }

/** `/assinaturas`: the services one can cancel, detected or registered, and the ones that are over. */
export default async function SubscriptionsPage() {
  await connection()
  const scope = await requirePainelScope()
  const today = await todayIso()
  const data = await loadLedgerSince(scope, today.slice(0, 7), today)

  return (
    <Main>{data.ok ? <SubscriptionsView data={data.data} today={today} /> : <Unavailable />}</Main>
  )
}
