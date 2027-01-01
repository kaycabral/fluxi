import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadAssets } from '@/features/assets/adapters/assets.repo'
import { assetMarks, NO_ASSETS } from '@/features/assets/core/assets'
import { loadLedgerSince } from '@/features/ledger/adapters/views'
import { CALENDAR_PREFS_COOKIE, parseCalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import { parseCalendarUrl, searchTextOf } from '@/features/ledger/core/calendar-url'
import { viewMonths } from '@/features/ledger/core/calendar-views'
import { earlier } from '@/features/ledger/core/history'
import { CalendarView } from '@/features/ledger/ui/calendar-view'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Transações — Fluxi' }

/**
 * `/transacoes`: the calendar of transactions, and the search over it. The view, the date and the filters live in the
 * URL and are read on the client (`parseCalendarUrl`), as is the search, so moving around never
 * waits for the server; here the URL only says which months to open with. The
 * client then reads older ones ahead (`useLedgerHistory`).
 */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await connection()
  const scope = await requirePainelScope()
  const today = await todayIso()
  const prefs = parseCalendarPrefs((await cookies()).get(CALENDAR_PREFS_COOKIE)?.value)
  const search = urlQuery(await searchParams)
  const { view, date } = parseCalendarUrl(search, { today, lastView: prefs.view })
  const { from } = viewMonths(view, date)
  const since = searchTextOf(search) === null ? from : earlier(from, today.slice(0, 7))
  const [data, assets] = await Promise.all([
    loadLedgerSince(scope, since, today),
    loadAssets(scope),
  ])

  return data.ok ? (
    // No box of its own: the calendar fills the shell.
    <main className="contents">
      <CalendarView
        key={scope.spaceId}
        data={data.data}
        today={today}
        prefs={prefs}
        // Optional extra: the calendar still renders without it.
        marks={assetMarks(assets.ok ? assets.data : NO_ASSETS, today)}
        filtersOwner={`${scope.userId}:${scope.spaceId}`}
      />
    </main>
  ) : (
    <main className="p-6">
      <Unavailable />
    </main>
  )
}

/** The single-valued params as a query string. */
function urlQuery(params: Record<string, string | string[] | undefined>): string {
  return new URLSearchParams(
    Object.entries(params).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : [],
    ),
  ).toString()
}
