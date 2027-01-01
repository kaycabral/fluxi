import type { Category } from './types'

/**
 * The emoji of a main category (`groupName`): shared by every category of the
 * group, so the first one set stands for all. Subcategories never have their
 * own.
 */
export function groupEmoji(
  groupName: string,
  categories: readonly Pick<Category, 'groupName' | 'emoji'>[],
): string | null {
  return categories.find((c) => c.groupName === groupName && c.emoji !== null)?.emoji ?? null
}

/** What a transaction row shows for its category: uncategorized, a main category's emoji, or a main category without one. */
export type CategoryMark =
  | { kind: 'none' }
  | { kind: 'emoji'; emoji: string; groupName: string }
  | { kind: 'plain'; groupName: string }

export function categoryMark(
  categoryId: string | null,
  categories: readonly Pick<Category, 'id' | 'groupName' | 'emoji'>[],
): CategoryMark {
  const category = categoryId === null ? undefined : categories.find((c) => c.id === categoryId)
  if (category === undefined) return { kind: 'none' }
  const emoji = groupEmoji(category.groupName, categories)
  return emoji === null
    ? { kind: 'plain', groupName: category.groupName }
    : { kind: 'emoji', emoji, groupName: category.groupName }
}

/** The emoji of the main category of `categoryId`; null = no category, or none set. */
export function groupEmojiOf(
  categoryId: string | null,
  categories: readonly Pick<Category, 'id' | 'groupName' | 'emoji'>[],
): string | null {
  const mark = categoryMark(categoryId, categories)
  return mark.kind === 'emoji' ? mark.emoji : null
}
