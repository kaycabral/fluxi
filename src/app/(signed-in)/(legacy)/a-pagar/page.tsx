import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadLedgerData } from '@/features/ledger/adapters/views'
import { payablesWindow } from '@/features/ledger/core/payments'
import { PayablesView } from '@/features/ledger/ui/payables-view'
import { Main, PageHeader } from '@cbrl/design'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'A pagar — Fluxi' }

export default async function PayablesPage() {
  await connection()
  const scope = await requirePainelScope()
  // The user's local date (São Paulo; no per-user time zone yet).
  const today = todayIso()
  const window = payablesWindow(today.slice(0, 7))
  const data = await loadLedgerData(scope, window, today)

  return (
    <Main className="grid gap-4">
      <PageHeader title="A pagar" />
      {data.ok ? <PayablesView data={data.data} window={window} today={today} /> : <Unavailable />}
    </Main>
  )
}
