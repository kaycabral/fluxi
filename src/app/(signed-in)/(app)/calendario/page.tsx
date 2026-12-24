import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadLedgerSince } from '@/features/ledger/adapters/views'
import { CALENDAR_PREFS_COOKIE, parseCalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import { parseCalendarUrl } from '@/features/ledger/core/calendar-url'
import { viewMonths } from '@/features/ledger/core/calendar-views'
import { CalendarView } from '@/features/ledger/ui/calendar-view'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Calendário — Fluxi' }

/**
 * `/calendario`: the calendar. The view, the date and the filters live in the
 * URL and are read on the client (`parseCalendarUrl`), so moving around never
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
  const { modo, data: day, mes } = await searchParams
  const { view, date } = parseCalendarUrl(urlQuery({ modo, data: day, mes }), {
    today,
    lastView: prefs.view,
  })
  const data = await loadLedgerSince(scope, viewMonths(view, date).from, today)

  return data.ok ? (
    <CalendarView
      key={scope.spaceId}
      data={data.data}
      today={today}
      prefs={prefs}
      filtersOwner={`${scope.userId}:${scope.spaceId}`}
    />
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
