'use client'

import { categoryMark } from '@/features/ledger/core/category-emoji'
import type { Category, EntryKind } from '@/features/ledger/core/types'
import { cn, ListItemMedia } from '@cbrl/design'
import { ArrowLeftRight, CircleDashed } from 'lucide-react'

/** Accessible name of the uncategorized mark. */
export const UNCATEGORIZED_LABEL = 'Sem categoria'
/** Accessible name of a transfer's mark. */
export const TRANSFER_LABEL = 'Transferência'

/** No tile behind it: the color of a row is its bar (`ColorBar`). */
const TILE = 'size-7 rounded-none bg-transparent leading-none [&_svg]:size-5'

/**
 * The leading mark of a transaction row: the emoji of its main category (never
 * a subcategory's; its initial when the main category has none), or a dashed
 * circle when it has no category yet, so what is left to categorize stands out.
 * A transfer never has a category (it only moves money between the user's own
 * accounts, e.g. paying the card bill): it shows the transfer arrows instead.
 */
export function CategoryIcon({
  categoryId,
  categories,
  kind,
  className,
}: {
  categoryId: string | null
  categories: readonly Pick<Category, 'id' | 'groupName' | 'emoji'>[]
  kind?: EntryKind
  className?: string
}) {
  if (kind === 'transfer') {
    return (
      <ListItemMedia role="img" aria-label={TRANSFER_LABEL} className={cn(TILE, className)}>
        <ArrowLeftRight aria-hidden />
      </ListItemMedia>
    )
  }
  const mark = categoryMark(categoryId, categories)
  if (mark.kind === 'emoji') {
    return (
      <ListItemMedia
        role="img"
        aria-label={mark.groupName}
        className={cn(TILE, 'text-xl', className)}
      >
        {mark.emoji}
      </ListItemMedia>
    )
  }
  if (mark.kind === 'plain') {
    return (
      <ListItemMedia
        role="img"
        aria-label={mark.groupName}
        className={cn(TILE, 'text-sm font-medium', className)}
      >
        {mark.groupName.slice(0, 1).toLocaleUpperCase('pt-BR')}
      </ListItemMedia>
    )
  }
  return (
    <ListItemMedia role="img" aria-label={UNCATEGORIZED_LABEL} className={cn(TILE, className)}>
      <CircleDashed aria-hidden />
    </ListItemMedia>
  )
}
