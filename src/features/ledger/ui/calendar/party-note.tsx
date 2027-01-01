'use client'

import { counterpartyInfo, partyName } from '@/features/ledger/core/counterparty'
import type { Entry } from '@/features/ledger/core/types'
import { useCalendar } from './context'

/** After the name in what a search found: the company or person of the other side. */
export function PartyNote({ entry }: { entry: Entry }) {
  const { detailed } = useCalendar()
  const party = partyName(entry) ?? counterpartyInfo(entry)?.text
  if (!detailed || party === undefined) return null
  return <span className="text-muted-foreground min-w-0 truncate font-normal">{party}</span>
}
