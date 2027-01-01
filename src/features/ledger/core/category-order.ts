import type { Category } from './types'

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** "Outros…", "Outras…": what is left when nothing else in its group fits. */
const isCatchAll = (name: string) => /^outr[oa]s\b/i.test(name.trim())

/**
 * The one order categories are listed in: main categories alphabetically, each
 * one's own alphabetically too, its "Outros…" last.
 */
export function sortCategories<T extends Pick<Category, 'groupName' | 'name'>>(
  categories: readonly T[],
): T[] {
  return [...categories].sort(
    (a, b) =>
      collator.compare(a.groupName, b.groupName) ||
      Number(isCatchAll(a.name)) - Number(isCatchAll(b.name)) ||
      collator.compare(a.name, b.name),
  )
}
