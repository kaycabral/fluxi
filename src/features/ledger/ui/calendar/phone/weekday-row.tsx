import { WEEKDAY_INITIALS } from '@/features/ledger/core/calendar-views'
import { cn } from '@cbrl/design'

/** The one-letter weekdays over the grid and the week strip. */
export function WeekdayRow() {
  return (
    <div className="grid grid-cols-7 py-1 text-center text-xs font-medium">
      {WEEKDAY_INITIALS.map((initial, i) => (
        <span
          key={`${initial}-${i}`}
          className={cn((i === 0 || i === 6) && 'text-muted-foreground')}
          aria-hidden
        >
          {initial}
        </span>
      ))}
    </div>
  )
}
