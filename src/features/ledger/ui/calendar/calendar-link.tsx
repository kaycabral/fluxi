'use client'

import type { CalendarViewMode } from '@/features/ledger/core/calendar-views'
import Link from 'next/link'
import type { ComponentProps } from 'react'
import { calendarHref } from '../transactions-link'
import { useCalendar } from './context'

/**
 * A link to another page of the calendar: a real URL (new tab, copy), but a
 * plain click moves on the client, over the ledger already loaded.
 */
export function CalendarLink({
  view,
  date,
  ...props
}: Omit<ComponentProps<typeof Link>, 'href' | 'prefetch' | 'onNavigate'> & {
  view: CalendarViewMode
  /** `null` = today. */
  date: string | null
}) {
  const { filters, goTo } = useCalendar()
  return (
    <Link
      {...props}
      href={calendarHref(view, date, filters)}
      prefetch={false}
      onNavigate={(event) => {
        event.preventDefault()
        goTo(view, date)
      }}
    />
  )
}
