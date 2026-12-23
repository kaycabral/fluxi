'use client'

import { useSearchParams } from 'next/navigation'
import { useSyncExternalStore } from 'react'

const CALENDAR_PATH = '/calendario'

/** Fired after {@link openCalendarUrl}: `pushState` itself fires no event. */
const URL_EVENT = 'fluxi:calendar-url'

/**
 * Moves the calendar to `href` without asking the server: a history entry
 * only (back/forward, reload and shared links keep working).
 */
export function openCalendarUrl(href: string): void {
  history.pushState(null, '', href)
  window.dispatchEvent(new Event(URL_EVENT))
}

function subscribe(onChange: () => void) {
  window.addEventListener(URL_EVENT, onChange)
  window.addEventListener('popstate', onChange)
  return () => {
    window.removeEventListener(URL_EVENT, onChange)
    window.removeEventListener('popstate', onChange)
  }
}

/**
 * The calendar's query string, read from the browser's own URL. The router
 * publishes URL changes in a transition, which React holds back while a server
 * action is saving (a payment, a drag): reading the URL directly turns the
 * page right away. The router's value covers the server render and the moments
 * the browser is not on the calendar yet.
 */
export function useCalendarSearch(): string {
  const routed = useSearchParams().toString()
  return useSyncExternalStore(
    subscribe,
    () => (location.pathname === CALENDAR_PATH ? location.search.slice(1) : routed),
    () => routed,
  )
}
