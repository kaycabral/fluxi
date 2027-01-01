'use client'

import { writeBrowserCookie } from '@/lib/browser-cookie'
import { DEFAULT_TIME_ZONE, TIME_ZONE_COOKIE, timeZoneOf } from '@/lib/time-zone'
import { useRouter } from 'next/navigation'
import { createContext, useContext, useEffect, type ReactNode } from 'react'

const TimeZoneContext = createContext(DEFAULT_TIME_ZONE)

/** The time zone the page was rendered in (same on server and client). */
export function useTimeZone(): string {
  return useContext(TimeZoneContext)
}

/**
 * Renders in `timeZone` (from the cookie) and, when the device is in another
 * one (first visit, a trip), remembers it and renders the page again.
 */
export function TimeZoneProvider({
  timeZone,
  children,
}: {
  timeZone: string
  children: ReactNode
}) {
  const router = useRouter()
  useEffect(() => {
    const device = timeZoneOf(Intl.DateTimeFormat().resolvedOptions().timeZone)
    if (device === timeZone) return
    writeBrowserCookie(TIME_ZONE_COOKIE, device, { path: '/' })
    router.refresh()
  }, [timeZone, router])
  return <TimeZoneContext value={timeZone}>{children}</TimeZoneContext>
}
