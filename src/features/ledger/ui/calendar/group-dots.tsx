'use client'

import { entryDot } from '@/features/ledger/core/labels'
import type { Landing } from '@/features/ledger/core/occurrence'
import { cn } from '@cbrl/design'
import { useCalendar } from './context'

/** Most colors a day tells before they stop being readable. */
const MAX_COLORS = 4

/**
 * What a small day has in it: one dot per budget group color, joined in a pill
 * (as Apple does). The phone's month and the desktop's year.
 */
export function GroupDots({
  landings,
  className,
  dotClassName = 'size-1.5',
}: {
  landings: readonly Landing[]
  className?: string
  dotClassName?: string
}) {
  const { data } = useCalendar()
  const colors = [...new Set(landings.map((l) => entryDot(l.entry, data.budgetGroups)))]
  return (
    <span
      aria-hidden
      data-slot="group-dots"
      className={cn('flex overflow-hidden rounded-full', className)}
    >
      {colors.slice(0, MAX_COLORS).map((color) => (
        <span key={color} className={cn(dotClassName, color)} />
      ))}
    </span>
  )
}
