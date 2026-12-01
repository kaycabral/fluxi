import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadLedgerData } from '@/features/ledger/adapters/views'
import { timelineWindow } from '@/features/ledger/core/timeline'
import { TimelineView } from '@/features/ledger/ui/timeline-view'
import { Main, PageHeader } from '@cbrl/design'
import { connection } from 'next/server'

export default async function TimelinePage() {
  await connection()
  const scope = await requirePainelScope()
  const day = todayIso()
  const today = day.slice(0, 7)
  const window = timelineWindow(today)
  const data = await loadLedgerData(scope, window, day)

  return (
    <Main className="grid gap-4">
      <PageHeader title="Linha do tempo" />
      {data.ok ? <TimelineView data={data.data} window={window} today={today} /> : <Unavailable />}
    </Main>
  )
}
