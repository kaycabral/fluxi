'use client'

import { formatMoney, formatSignedMoney } from '@/features/ledger/core/format'
import type { Landing } from '@/features/ledger/core/occurrence'
import { paymentStatus } from '@/features/ledger/core/payments'
import { displayName } from '@/features/ledger/core/text-case'
import { targetFor } from '@/features/ledger/core/view'
import { cn } from '@cbrl/design'
import { ColorBar, EntryEmoji } from '../../entry-mark'
import { useLedgerUi } from '../../ledger-shell'
import { PaidToggle } from '../../paid-controls'
import { useCalendar } from '../context'
import { OverdueMark, PAID_CLASS } from '../event-chip'
import { PartyNote } from '../party-note'

/**
 * One transaction in a phone's day list, on one line as in Apple's Calendar:
 * the bar of its budget group, the emoji of its category, its name and the amount. A tap
 * opens it; paid ones are faded, as on the desktop.
 */
export function EntryRow({
  landing,
  narrow = false,
  block = false,
}: {
  landing: Landing
  /** Half the screen: the amount under the name. */
  narrow?: boolean
  /** A block on the hour it happened, as an event of a calendar. */
  block?: boolean
}) {
  const { data, today } = useCalendar()
  const { openEdit } = useLedgerUi()
  const { entry, amountCents } = landing
  const amount =
    entry.kind === 'transfer' ? formatMoney(Math.abs(amountCents)) : formatSignedMoney(amountCents)
  const status = paymentStatus(landing, data.payments, today)
  const name = (
    <>
      <EntryEmoji entry={entry} categories={data.categories} />
      <span className="truncate">{displayName(entry.description)}</span>
    </>
  )
  return (
    <li
      className={cn(
        'flex min-w-0 items-center gap-1',
        block
          ? 'bg-muted rounded-md px-2'
          : 'border-border-subtle min-h-11 border-b last:border-b-0',
      )}
    >
      <button
        type="button"
        onClick={() => openEdit(targetFor(data, landing))}
        className={cn(
          'active:bg-muted flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left text-sm',
          block ? 'min-h-9' : 'min-h-10',
          status === 'paid' && PAID_CLASS,
        )}
      >
        <ColorBar
          entry={entry}
          budgetGroups={data.budgetGroups}
          className={narrow ? 'h-8' : 'h-6'}
        />
        {narrow ? (
          <span className="grid min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1 font-medium">{name}</span>
            {/* No room for the toggle that says it is late. */}
            <span className="flex items-center gap-1 text-xs tabular-nums">
              {status === 'overdue' && <OverdueMark />}
              {amount}
            </span>
          </span>
        ) : (
          <>
            <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
              {name} <PartyNote entry={entry} />
            </span>
            <span className="shrink-0 tabular-nums">{amount}</span>
          </>
        )}
      </button>
      {!narrow && <PaidToggle landing={landing} paid={status === 'paid'} />}
    </li>
  )
}
