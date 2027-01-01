'use client'

import { cellOf, type DayCell } from '@/features/ledger/core/calendar-views'
import { formatAmountFromCents } from '@cbrl/br/money'
import { cn } from '@cbrl/design'

/**
 * Beside a year: the accumulated balance at the end of its last day, as each
 * month tells its own, and as quietly. Nothing while it is not known.
 */
export function YearBalance({
  year,
  cells,
  className,
}: {
  year: string
  /** Those of its December at least. */
  cells: ReadonlyMap<string, DayCell>
  className?: string
}) {
  const cents = cellOf(cells, `${year}-12-31`).endBalanceCents
  if (cents === null) return null
  return (
    <span
      aria-label={`Saldo no fim de ${year}`}
      className={cn('text-muted-foreground text-xs tabular-nums', className)}
    >
      {formatAmountFromCents(cents)}
    </span>
  )
}
