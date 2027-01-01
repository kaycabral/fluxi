import { entryDot } from '@/features/ledger/core/labels'
import type { BudgetGroup, Entry } from '@/features/ledger/core/types'
import { cn } from '@cbrl/design'
import type { ReactNode } from 'react'

/**
 * How the transaction dialog begins, reading or editing: the bar with its
 * color, as tall as what is beside it (its name, amount and day), as an event
 * of Apple's Calendar.
 */
export function EntryHead({
  entry,
  budgetGroups,
  children,
}: {
  entry: Pick<Entry, 'kind' | 'budgetGroup'>
  budgetGroups: readonly BudgetGroup[]
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 gap-3">
      <span
        aria-hidden
        className={cn('w-1 shrink-0 rounded-full', entryDot(entry, budgetGroups))}
      />
      {children}
    </div>
  )
}
