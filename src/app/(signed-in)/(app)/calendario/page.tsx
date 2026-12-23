import { Unavailable } from '@/app/(signed-in)/_components/unavailable'
import { requirePainelScope, todayIso } from '@/app/(signed-in)/_lib/session'
import { loadLedgerData } from '@/features/ledger/adapters/views'
import { CALENDAR_PREFS_COOKIE, parseCalendarPrefs } from '@/features/ledger/core/calendar-prefs'
import { viewFromSlug, viewMonths } from '@/features/ledger/core/calendar-views'
import { isoDaySchema, monthSchema } from '@/features/ledger/core/schemas'
import { parseSearchParams } from '@/features/ledger/core/search'
import { CalendarView } from '@/features/ledger/ui/calendar-view'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { connection } from 'next/server'

export const metadata: Metadata = { title: 'Calendário — Fluxi' }

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

/** `?data=`, else the 1st of an old `?mes=` link, else today. */
function dateOf(params: Record<string, string | string[] | undefined>, today: string): string {
  const parsedDate = isoDaySchema.safeParse(first(params.data))
  if (parsedDate.success) return parsedDate.data
  const parsedMonth = monthSchema.safeParse(first(params.mes))
  return parsedMonth.success ? `${parsedMonth.data}-01` : today
}

/**
 * `/calendario`: the calendar. `?modo=` picks the view (else
 * the last one used, from the prefs cookie), `?data=` the day it shows (old
 * `?mes=` links still work), the other params are the filters of `/transacoes`.
 */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await connection()
  const scope = await requirePainelScope()
  const params = await searchParams
  const today = await todayIso()
  const prefs = parseCalendarPrefs((await cookies()).get(CALENDAR_PREFS_COOKIE)?.value)
  const view = viewFromSlug(first(params.modo)) ?? prefs.view
  const date = dateOf(params, today)
  // The filters, as in `/transacoes` (`?banco=…&conta=…&categoria=…`); dates come from the view.
  const query = {
    ...parseSearchParams({ get: (name) => first(params[name]) || null }),
    text: '',
    sort: 'asc' as const,
    from: '',
    to: '',
  }
  const data = await loadLedgerData(scope, viewMonths(view, date), today)

  return data.ok ? (
    <CalendarView
      data={data.data}
      view={view}
      date={date}
      query={query}
      today={today}
      prefs={{ ...prefs, view }}
    />
  ) : (
    <main className="p-6">
      <Unavailable />
    </main>
  )
}
