'use client'

import { useTimeZone } from '@/components/time-zone'
import type { DayCell } from '@/features/ledger/core/calendar-views'
import { dayHeading, formatMoney } from '@/features/ledger/core/format'
import { byHour } from '@/features/ledger/core/moment'
import type { Landing } from '@/features/ledger/core/occurrence'
import { columnDayHeading, dayTotals, shortDayHeading } from '@/features/ledger/core/phone-calendar'
import { cn } from '@cbrl/design'
import { useCalendar } from '../context'
import { MarkChip, useMarks } from '../mark-chip'
import { EntryRow } from './entry-row'

/** `AGENDA_PX.heading` and `FOUND_PX.heading`. */
const HEADING_PX = { all: 'h-[52px]', found: 'h-[34px]' } as const

/** A day of the phone calendar: its date and end balance, then its transactions. */
export function DayList({
  cell,
  totals = false,
  narrow = false,
  listed,
}: {
  cell: DayCell
  /** A day on its own: what came in and out under the date, and the hours it happened. */
  totals?: boolean
  /** Half the screen: the amount under the name. */
  narrow?: boolean
  /**
   * One of many in a list, its date on top: `all` of the day or what a search
   * `found` of it, with no balance under the date.
   */
  listed?: keyof typeof HEADING_PX
}) {
  const { today } = useCalendar()
  const items = cell.landings
  const marks = useMarks()(cell.date)
  const timeZone = useTimeZone()
  // The hours are for a day on its own; in a list of days the rows just tell their time.
  const { untimed, hours } = totals ? byHour(items, timeZone) : { untimed: items, hours: [] }
  const { inCents, outCents } = dayTotals(cell.landings)
  const balance = cell.endBalanceCents
  /** A day filling the screen: the strip above already says which, under its month and year. */
  const alone = totals && !narrow
  return (
    <section
      aria-label={dayHeading(cell.date, today)}
      className={cn('flex min-h-full flex-col', narrow ? 'px-2' : 'px-4', !listed && 'pb-28')}
    >
      {alone ? (
        <p className="text-muted-foreground flex flex-wrap gap-x-4 pt-3 pb-1 text-sm tabular-nums">
          {balance !== null && (
            <span>
              Saldo <span className="text-foreground font-medium">{formatMoney(balance)}</span>
            </span>
          )}
          {inCents > 0 && <span>Entradas {formatMoney(inCents)}</span>}
          {outCents < 0 && <span>Saídas {formatMoney(-outCents)}</span>}
        </p>
      ) : (
        <header
          className={cn(
            // As Apple's list: the date, a quiet line under it, a hairline. Nothing
            // on the right, where the amounts are.
            !narrow && 'border-border-subtle border-b',
            // `AGENDA_PX.heading`: the list places its days by it. In px, not rem: the
            // phone's root font is larger, and each row would eat into the space after the day.
            listed ? 'bg-background sticky top-0 z-10 pt-1.5' : 'pt-3 pb-1.5',
            listed && HEADING_PX[listed],
          )}
        >
          <h2
            className={cn(
              'max-w-full min-w-0 truncate text-sm font-semibold',
              cell.date === today && 'text-interactive',
              // As its number in the month: the day ends below zero.
              balance !== null && balance < 0 && 'text-destructive',
            )}
          >
            {narrow ? columnDayHeading(cell.date) : shortDayHeading(cell.date, today)}
          </h2>
          {balance !== null && (
            <p className="text-muted-foreground text-xs tabular-nums">
              Saldo {formatMoney(balance)}
            </p>
          )}
        </header>
      )}
      {totals && narrow && items.length > 0 && (
        <p className="text-muted-foreground flex flex-wrap gap-x-4 pb-1 text-xs tabular-nums">
          {inCents > 0 && <span>Entradas {formatMoney(inCents)}</span>}
          {outCents < 0 && <span>Saídas {formatMoney(-outCents)}</span>}
        </p>
      )}
      {marks.length > 0 && (
        <div className={cn(listed && '*:h-[44px] *:min-h-0')}>
          {marks.map((mark) => (
            <MarkChip key={mark.id} mark={mark} variant="row" />
          ))}
        </div>
      )}
      {items.length + marks.length === 0 && (
        <p className="text-muted-foreground grid flex-1 place-items-center text-center text-sm">
          Nenhuma transação.
        </p>
      )}
      {items.length > 0 && (
        <>
          <EntryList landings={untimed} narrow={narrow} listed={listed !== undefined} />
          {hours.length > 0 && (
            <ol className="pt-1">
              {hours.map(({ hour, landings }) => (
                <li
                  key={hour}
                  className={cn(
                    'border-border-subtle grid min-h-10 border-t py-0.5',
                    narrow ? 'grid-cols-[1.75rem_1fr]' : 'grid-cols-[3rem_1fr]',
                  )}
                >
                  <span className="text-muted-foreground pt-0.5 text-xs tabular-nums">
                    {narrow ? `${hour}h` : `${String(hour).padStart(2, '0')}:00`}
                  </span>
                  <EntryList landings={landings} narrow={narrow} blocks />
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  )
}

function EntryList({
  landings,
  narrow,
  blocks = false,
  listed = false,
}: {
  landings: readonly Landing[]
  narrow: boolean
  /** Tinted blocks, on the hours. */
  blocks?: boolean
  /** Rows of the one height the list counts with (`AGENDA_PX.row`). */
  listed?: boolean
}) {
  if (landings.length === 0) return null
  return (
    <ul className={cn('min-w-0', blocks && 'grid gap-0.5', listed && '*:h-[44px] *:min-h-0')}>
      {landings.map((landing, index) => (
        <EntryRow
          key={`${landing.entry.id}-${landing.competence}-${index}`}
          landing={landing}
          narrow={narrow}
          block={blocks}
        />
      ))}
    </ul>
  )
}
