'use client'

import { groupEmojiOf } from '@/features/ledger/core/category-emoji'
import { entryDot } from '@/features/ledger/core/labels'
import type { BudgetGroup, Category, Entry } from '@/features/ledger/core/types'
import { cn } from '@cbrl/design'
import { ArrowLeftRight } from 'lucide-react'
import { CategoryIcon } from './category-icon'

/**
 * The thin bar that tells the color of a transaction beside its text, as the
 * events of Apple's Calendar: its budget group's, green for income, blue for a
 * transfer. The only place a row shows it.
 */
export function ColorBar({
  entry,
  budgetGroups,
  className,
}: {
  entry: Pick<Entry, 'kind' | 'budgetGroup'>
  budgetGroups: readonly BudgetGroup[]
  className?: string
}) {
  return (
    <span
      aria-hidden
      data-slot="color-bar"
      className={cn('h-3.5 w-0.75 shrink-0 rounded-full', entryDot(entry, budgetGroups), className)}
    />
  )
}

/** What leads a transaction in a list: the bar of its budget group and the emoji of its main category. */
export function EntryMark({
  entry,
  data,
  size = 'default',
}: {
  entry: Pick<Entry, 'kind' | 'budgetGroup' | 'categoryId'>
  data: { categories: readonly Category[]; budgetGroups: readonly BudgetGroup[] }
  size?: 'default' | 'sm'
}) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      <ColorBar
        entry={entry}
        budgetGroups={data.budgetGroups}
        className={size === 'sm' ? 'h-7' : 'h-9'}
      />
      <CategoryIcon
        categoryId={entry.categoryId}
        kind={entry.kind}
        categories={data.categories}
        className={size === 'sm' ? 'size-5 text-base [&_svg]:size-4' : undefined}
      />
    </span>
  )
}

/** The emoji before a name in the calendar, as in Apple's; nothing without a category. */
export function EntryEmoji({
  entry,
  categories,
}: {
  entry: Pick<Entry, 'kind' | 'categoryId'>
  categories: readonly Category[]
}) {
  if (entry.kind === 'transfer') {
    return <ArrowLeftRight aria-hidden className="text-muted-foreground size-3.5 shrink-0" />
  }
  const emoji = groupEmojiOf(entry.categoryId, categories)
  return emoji === null ? null : (
    <span aria-hidden className="shrink-0">
      {emoji}
    </span>
  )
}
