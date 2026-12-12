'use client'

import { categoryMark } from '@/features/ledger/core/category-emoji'
import type { Category } from '@/features/ledger/core/types'
import { cn, ListItemMedia } from '@cbrl/design'
import { CircleDashed } from 'lucide-react'

/** Accessible name of the uncategorized mark. */
export const UNCATEGORIZED_LABEL = 'Sem categoria'

/**
 * The leading tile of a transaction row: the emoji of its main category (never
 * a subcategory's; its initial when the main category has none), or a dashed
 * circle when it has no category yet, so what is left to categorize stands out.
 */
export function CategoryIcon({
  categoryId,
  categories,
  className,
}: {
  categoryId: string | null
  categories: readonly Pick<Category, 'id' | 'groupName' | 'emoji'>[]
  className?: string
}) {
  const mark = categoryMark(categoryId, categories)
  if (mark.kind === 'emoji') {
    return (
      <ListItemMedia role="img" aria-label={mark.groupName} className={cn('text-lg', className)}>
        {mark.emoji}
      </ListItemMedia>
    )
  }
  if (mark.kind === 'plain') {
    return (
      <ListItemMedia
        role="img"
        aria-label={mark.groupName}
        className={cn('text-sm font-medium', className)}
      >
        {mark.groupName.slice(0, 1).toLocaleUpperCase('pt-BR')}
      </ListItemMedia>
    )
  }
  return (
    <ListItemMedia
      role="img"
      aria-label={UNCATEGORIZED_LABEL}
      className={cn('ring-border ring-dashed bg-transparent ring-1', className)}
    >
      <CircleDashed aria-hidden />
    </ListItemMedia>
  )
}
