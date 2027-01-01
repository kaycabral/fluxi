import 'server-only'

import { isoDayOf } from '@/features/ledger/core/format'
import { cookies } from 'next/headers'
import { TIME_ZONE_COOKIE, timeZoneOf } from './time-zone'

/** The viewer's time zone, as their device last told (`TimeZoneProvider`). */
export async function viewerTimeZone(): Promise<string> {
  return timeZoneOf((await cookies()).get(TIME_ZONE_COOKIE)?.value)
}

/**
 * The viewer's today as `YYYY-MM-DD`. What feeds the bank sync keeps
 * `isoDayOf(new Date())` (São Paulo): the banks date their entries there.
 */
export async function viewerToday(): Promise<string> {
  return isoDayOf(new Date(), await viewerTimeZone())
}
