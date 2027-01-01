'use client'

import { useSearchParams } from 'next/navigation'
import { useSyncExternalStore } from 'react'

/** `pushState` and `replaceState` fire no event of their own. */
const URL_EVENT = 'fluxi:url-query'

/**
 * Changes the URL's query on the client, without asking the server for the
 * page: how every screen keeps its filters (and the calendar its date).
 * `push` adds a history entry (moving somewhere), `replace` does not
 * (narrowing what is on screen). Never `router.push` for these: it would
 * reload the whole ledger on each choice.
 */
export function setUrlQuery(href: string, mode: 'push' | 'replace'): void {
  if (mode === 'push') history.pushState(null, '', href)
  else history.replaceState(null, '', href)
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
 * The query string of the screen at `path`, read from the browser's own URL.
 * The router publishes URL changes in a transition, which React holds back
 * while a server action is saving (a payment, a drag): reading the URL
 * directly answers right away. The router's value covers the server render and
 * the moments the browser is on another page.
 */
export function useUrlQuery(path: string): string {
  const routed = useSearchParams().toString()
  return useSyncExternalStore(
    subscribe,
    () => (location.pathname === path ? location.search.slice(1) : routed),
    () => routed,
  )
}
