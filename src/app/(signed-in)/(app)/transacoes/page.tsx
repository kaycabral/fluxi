import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadLedgerSince } from '@/features/ledger/adapters/views'
import { addMonths } from '@/features/ledger/core/month'
import { parseSearchParams } from '@/features/ledger/core/search'
import { SearchView } from '@/features/ledger/ui/search-view'
import { Main } from '@cbrl/design'
import type { Metadata } from 'next'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Transações — Fluxi' }

/** Months before the current one the list opens with (a few pages of it). */
const MONTHS_BACK = 2

/**
 * `/transacoes`: every occurrence of the ledger, newest first. Search and
 * filters run on the client, from the query in the URL (`SEARCH_PARAMS`); here
 * it only says how far back to open (a link to an older period). The client
 * then reads the rest of the history behind the screen (`useLedgerHistory`).
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await connection()
  const scope = await requirePainelScope()
  const today = await todayIso()
  const { de } = await searchParams
  const { from } = parseSearchParams(
    new URLSearchParams(typeof de === 'string' ? { de } : undefined),
  )
  const recent = addMonths(today.slice(0, 7), -MONTHS_BACK)
  const asked = from.slice(0, 7)
  const since = asked !== '' && asked < recent ? asked : recent
  const data = await loadLedgerSince(scope, since, today)

  return (
    <Main>
      {data.ok ? (
        <SearchView
          key={scope.spaceId}
          data={data.data}
          today={today}
          filtersOwner={`${scope.userId}:${scope.spaceId}`}
        />
      ) : (
        <Unavailable />
      )}
    </Main>
  )
}
