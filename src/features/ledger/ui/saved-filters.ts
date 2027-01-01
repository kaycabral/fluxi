import { setUrlQuery } from '@/hooks/use-url-query'
import { useCallback, useLayoutEffect } from 'react'

/** The screens that remember their filters, each its own (the names are their routes). */
type FilterScreen = 'painel' | 'transacoes'

/** "Transações" was "Calendário": what people have saved is under that name. */
const STORED_AS = { painel: 'painel', transacoes: 'calendario' } as const

const keyOf = (screen: FilterScreen, owner: string) => `fluxi:${STORED_AS[screen]}:filtros:${owner}`

/**
 * The filters of `screen` kept in the browser, per user and space (`owner`),
 * as the query string that brings them back (`''` = no filter). Storage
 * refusing (private mode, quota) only means nothing is remembered.
 */
export function saveFilters(screen: FilterScreen, owner: string, params: string): void {
  try {
    window.localStorage.setItem(keyOf(screen, owner), params)
  } catch {
    // Not remembered; the URL still holds the query.
  }
}

/** The saved query string, or null when none was saved. */
export function savedFilters(screen: FilterScreen, owner: string): string | null {
  try {
    return window.localStorage.getItem(keyOf(screen, owner))
  } catch {
    return null
  }
}

/**
 * Makes `screen` open as it was left: coming to its bare address (the menu,
 * the app opening) brings the saved filters back into the URL, while a link
 * that carries its own query wins. `search` is the screen's current query.
 * Returns what to call with the filters the user picks.
 */
export function useRememberedFilters(
  screen: FilterScreen,
  owner: string | undefined,
  search: string,
): (params: string) => void {
  // Before paint, so the screen does not flash unfiltered.
  useLayoutEffect(() => {
    const path = `/${screen}`
    if (owner === undefined || search !== '') return
    if (location.pathname !== path || location.search !== '') return
    const saved = savedFilters(screen, owner)
    if (saved) setUrlQuery(`${path}?${saved}`, 'replace')
  }, [screen, owner, search])
  return useCallback(
    (params) => {
      if (owner !== undefined) saveFilters(screen, owner, params)
    },
    [screen, owner],
  )
}
