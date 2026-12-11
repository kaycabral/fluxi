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

/** Offered first in the picker; any other emoji can be typed. */
export const EMOJI_SUGGESTIONS = [
  '💰',
  '🏠',
  '🏦',
  '🛒',
  '🧾',
  '🩺',
  '🛡️',
  '🚗',
  '🏛️',
  '🍽️',
  '🎬',
  '✈️',
  '🛍️',
  '⚽',
  '💅',
  '🎓',
  '📈',
  '📦',
  '🐾',
  '💡',
  '📱',
  '🎁',
  '👶',
  '🧒',
  '🏥',
  '💊',
  '⛽',
  '🚌',
  '🍔',
  '☕',
  '🍺',
  '🎮',
  '🎵',
  '📚',
  '🧹',
  '🔧',
  '💼',
  '💳',
  '🏋️',
  '❤️',
] as const

/** One emoji (a single grapheme with a pictograph). */
export function isEmoji(value: string): boolean {
  const graphemes = [...new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(value)]
  return graphemes.length === 1 && /\p{Extended_Pictographic}/u.test(value)
}
