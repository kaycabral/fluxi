import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadLedgerData } from '@/features/ledger/adapters/views'
import { CALENDAR_PREFS_COOKIE, parseCalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import { CalendarView } from '@/features/ledger/ui/calendar-view'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Calendário — Fluxi' }

/** Every month the database can hold: the calendar walks any date without a round trip. */
const ALL_TIME = { from: '1900-01', to: '9999-12' }

/**
 * `/calendario`: the calendar. The whole ledger comes once; the view, the date
 * and the filters live in the URL and are read on the client
 * (`parseCalendarUrl`), so moving around never waits for the server.
 */
export default async function CalendarPage() {
  await connection()
  const scope = await requirePainelScope()
  const today = await todayIso()
  const prefs = parseCalendarPrefs((await cookies()).get(CALENDAR_PREFS_COOKIE)?.value)
  const data = await loadLedgerData(scope, ALL_TIME, today)

  return data.ok ? (
    <CalendarView data={data.data} today={today} prefs={prefs} />
  ) : (
    <main className="p-6">
      <Unavailable />
    </main>
  )
}
