'use client'

import { isMovable } from '@/features/ledger/core/calendar'
import { partyName } from '@/features/ledger/core/counterparty'
import { formatMoney, formatSignedMoney } from '@/features/ledger/core/format'
import type { Landing } from '@/features/ledger/core/occurrence'
import { paymentFor, paymentStatus, type PaymentStatus } from '@/features/ledger/core/payments'
import { displayName } from '@/features/ledger/core/text-case'
import { targetFor } from '@/features/ledger/core/view'
import { formatAmountFromCents } from '@cbrl/br/money'
import { cn } from '@cbrl/design'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { ColorBar, EntryEmoji } from '../entry-mark'
import { useLedgerUi } from '../ledger-shell'
import { PaidToggle } from '../paid-controls'
import { useCalendar } from './context'
import { PartyNote } from './party-note'

/** What already happened (marked as paid, or the bank's) steps back, in every calendar. */
export const PAID_CLASS = 'opacity-50'

/** Past its day and still open, where no toggle says it: the one red thing of an entry. */
export function OverdueMark() {
  return <CircleAlert className="text-destructive size-3 shrink-0" aria-label="Atrasada" />
}

const STATUS_TITLES: Record<PaymentStatus, (amountCents: number) => string> = {
  paid: (amountCents) => (amountCents > 0 ? 'recebido' : 'pago'),
  overdue: () => 'atrasada',
  upcoming: () => '',
}

/**
 * One occurrence in the calendar: a fixed-height chip, or a schedule row, in
 * the one order of every calendar (the phone's `EntryRow`): bar, emoji, name,
 * amount, and at the end whether it is paid. A click opens it; whole occurrences drag to
 * another day. Paid ones are faded, overdue ones red.
 */
export function EventChip({
  landing,
  variant = 'chip',
}: {
  landing: Landing
  variant?: 'chip' | 'row'
}) {
  const { data, today, dragged, setDragged } = useCalendar()
  const { openEdit } = useLedgerUi()
  const status = paymentStatus(landing, data.payments, today)
  const statusTitle = STATUS_TITLES[status](landing.amountCents)
  const title = displayName(landing.entry.description)
  const party = partyName(landing.entry)
  const movable = isMovable(landing)
  const cents = chipCents(landing)
  const plus = cents > 0 && landing.entry.kind !== 'transfer' ? '+' : ''
  const amount = `${plus}${formatAmountFromCents(cents)}`

  const chip = (
    <button
      type="button"
      onClick={() => openEdit(targetFor(data, landing))}
      title={`${title}${party === null ? '' : ` · ${party}`} ${signedAmount(landing)}${statusTitle === '' ? '' : ` (${statusTitle})`}`}
      draggable={movable}
      onDragStart={(e) => {
        // Firefox only starts a drag with data set.
        e.dataTransfer.setData('text/plain', title)
        e.dataTransfer.effectAllowed = 'move'
        setDragged(landing)
      }}
      onDragEnd={() => setDragged(null)}
      className={cn(
        'hover:bg-muted relative flex w-full min-w-0 items-center text-left',
        variant === 'chip'
          ? '@container h-5 gap-1 rounded px-1 text-xs leading-5'
          : 'h-full min-h-9 gap-2 rounded-md px-2 text-sm',
        movable && 'cursor-grab active:cursor-grabbing',
        status === 'paid' && PAID_CLASS,
        dragged === landing && 'opacity-40',
      )}
    >
      {variant === 'chip' ? (
        <>
          <ColorBar entry={landing.entry} budgetGroups={data.budgetGroups} />
          <span className="flex min-w-0 flex-1 items-center gap-1 font-medium">
            <EntryEmoji entry={landing.entry} categories={data.categories} />
            <span className="truncate">{title}</span>
          </span>{' '}
          <span className="sr-only">{amount}</span>
          <span aria-hidden className="shrink-0 tabular-nums">
            {amount.slice(0, -3)}
            {/* A narrow cell leaves the room to the name; the tooltip has the cents. */}
            <span className="@max-[9rem]:hidden">{amount.slice(-3)}</span>
          </span>
          {status === 'paid' && !landing.entry.fromBank && (
            <CircleCheck className="size-3 shrink-0" aria-label={statusTitle} />
          )}
          {status === 'overdue' && <OverdueMark />}
        </>
      ) : (
        <>
          <ColorBar entry={landing.entry} budgetGroups={data.budgetGroups} className="h-6" />
          <EntryEmoji entry={landing.entry} categories={data.categories} />
          <span className="flex min-w-0 flex-1 gap-2 font-medium">
            <span className="truncate">{title}</span> <PartyNote entry={landing.entry} />
          </span>
          <span className="shrink-0 tabular-nums">{amount}</span>
        </>
      )}
    </button>
  )
  if (variant === 'chip') return chip
  return <RowFrame landing={landing}>{chip}</RowFrame>
}

/** Lists (schedule, day panel): the row and, beside it, "Pago" in one tap. */
function RowFrame({ landing, children }: { landing: Landing; children: React.ReactNode }) {
  const { data } = useCalendar()
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-md">
      <div className="min-w-0 flex-1">{children}</div>
      <PaidToggle landing={landing} paid={paymentFor(landing, data.payments) !== undefined} />
    </div>
  )
}

/** What a chip shows: the signed amount, a transfer's magnitude (its accounts show the way). */
function chipCents(landing: Landing): number {
  return landing.entry.kind === 'transfer' ? Math.abs(landing.amountCents) : landing.amountCents
}

/** `-R$ 10,00` out, `+R$ 10,00` in; transfers plain. */
function signedAmount(landing: Landing): string {
  const cents = chipCents(landing)
  return landing.entry.kind === 'transfer' ? formatMoney(cents) : formatSignedMoney(cents)
}
