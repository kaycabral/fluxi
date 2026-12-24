import { searchParamsOf, type SearchQuery } from '@/features/ledger/core/search'

const PREFIX = 'fluxi:transacoes:filtros:'

/**
 * The filters of "Transações" kept in the browser, per user and space
 * (`owner`), so leaving the page and coming back finds them as they were.
 * The search text is left out: it belongs to one visit. Storage refusing
 * (private mode, quota) only means nothing is remembered.
 */
export function saveFilters(owner: string, query: SearchQuery): void {
  try {
    window.localStorage.setItem(PREFIX + owner, searchParamsOf({ ...query, text: '' }))
  } catch {
    // Not remembered; the URL still holds the query.
  }
}

/** The saved query string (`''` = no filter), or null when none was saved. */
export function savedFilters(owner: string): string | null {
  try {
    return window.localStorage.getItem(PREFIX + owner)
  } catch {
    return null
  }
}
