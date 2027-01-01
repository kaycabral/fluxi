import { normalizeSearch } from '@cbrl/design'

/**
 * The switcher's lists, the same rules as Oilio's units: few spaces are all
 * in the account menu; past the limit it shows a quick list of recent ones and
 * a searchable "Todos os espaços".
 */

/** Above this many spaces the menu shows the quick list and the lists get a search. */
export const SPACE_MENU_INLINE_LIMIT = 5

export const RECENT_SPACES_LIMIT = 3

type Named = { id: string; name: string }

/**
 * The quick list, kept per device: `shown` is the order the rows are drawn in,
 * `used` the ids from the most recently used.
 */
export type RecentSpaces = { shown: readonly string[]; used: readonly string[] }

export const NO_RECENT_SPACES: RecentSpaces = { shown: [], used: [] }

/**
 * Puts `id` in the quick list without moving the rows already there: a shown
 * one keeps its place, a hidden one takes the end and pushes out the least
 * recently used.
 */
function place(shown: readonly string[], used: readonly string[], id: string): string[] {
  if (shown.includes(id)) return [...shown]
  const rank = (other: string) => {
    const at = used.indexOf(other)
    return at === -1 ? Number.POSITIVE_INFINITY : at
  }
  const evicted = shown.reduce((worst, other) => (rank(other) >= rank(worst) ? other : worst))
  return [...shown.filter((other) => other !== evicted), id]
}

/**
 * The rows of the quick list: the remembered ones that still exist, topped up
 * in the order of `spaces`, with the current one always among them.
 */
export function recentSpaces<T extends Named>(
  spaces: readonly T[],
  recent: RecentSpaces,
  currentId: string,
): T[] {
  const known = new Set(spaces.map((s) => s.id))
  const kept = recent.shown.filter((id) => known.has(id))
  const rest = spaces.map((s) => s.id).filter((id) => !kept.includes(id))
  const ids = [...kept, ...rest].slice(0, RECENT_SPACES_LIMIT)
  const shown = known.has(currentId) ? place(ids, recent.used, currentId) : ids
  return shown.flatMap((id) => spaces.filter((s) => s.id === id))
}

/** The quick list after switching from `currentId` to `id`. */
export function rememberSpace(
  recent: RecentSpaces,
  spaces: readonly Named[],
  currentId: string,
  id: string,
): RecentSpaces {
  const shown = recentSpaces(spaces, recent, currentId).map((s) => s.id)
  const before = [...new Set([currentId, ...recent.used])]
  const used = [id, ...before.filter((other) => other !== id)].slice(0, spaces.length)
  return { shown: place(shown, before, id), used }
}

/** Accent- and case-insensitive match on the name, in the order of `spaces`. */
export function searchSpaces<T extends Named>(spaces: readonly T[], query: string): T[] {
  const needle = normalizeSearch(query)
  return spaces.filter((s) => normalizeSearch(s.name).includes(needle))
}
