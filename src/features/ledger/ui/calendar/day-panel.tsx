'use client'

import { cellOf, WEEKDAY_SHORT, weekdayOf } from '@/features/ledger/core/calendar-views'
import { formatAmountFromCents } from '@cbrl/br/money'
import { Button, cn } from '@cbrl/design'
import { Plus, X } from 'lucide-react'
import { useCalendar } from './context'
import { dayNumberClass } from './day-number'
import { EventChip } from './event-chip'
import { MarkChip, useMarks } from './mark-chip'

export { WEEKDAY_SHORT }

/**
 * Every occurrence of one day, in a popover (Google Calendar's "Mais N" card):
 * weekday, big day number, the balance at the end of the day and the full list.
 */
export function DayPanel({ date, onClose }: { date: string; onClose: () => void }) {
  const { cells, openQuick, today } = useCalendar()
  const cell = cellOf(cells, date)
  const items = cell.landings
  const marks = useMarks()(date)
  const negative = cell.endBalanceCents !== null && cell.endBalanceCents < 0
  return (
    <div className="grid gap-2" aria-label={`Transações de ${date}`}>
      <div className="flex items-start justify-between">
        <span className="w-8" />
        <div className="grid justify-items-center">
          <span className="text-muted-foreground text-xs font-medium">
            {WEEKDAY_SHORT[weekdayOf(date)]}
          </span>
          <span
            className={cn(
              'grid size-11 place-items-center rounded-full text-2xl',
              dayNumberClass({ negative, isToday: date === today }),
            )}
          >
            {Number(date.slice(8, 10))}
          </span>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Fechar" onClick={onClose}>
          <X />
        </Button>
      </div>
      {cell.endBalanceCents !== null && (
        <p className="text-muted-foreground text-center text-xs tabular-nums">
          Saldo no fim do dia: {formatAmountFromCents(cell.endBalanceCents)}
        </p>
      )}
      <div className="grid max-h-80 gap-0.5 overflow-y-auto">
        {marks.map((mark) => (
          <MarkChip key={mark.id} mark={mark} variant="row" />
        ))}
        {items.map((landing, index) => (
          <EventChip key={`${landing.entry.id}-${index}`} landing={landing} variant="row" />
        ))}
        {items.length + marks.length === 0 && (
          <p className="text-muted-foreground py-2 text-center text-sm">Nada neste dia.</p>
        )}
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          onClose()
          openQuick(date)
        }}
      >
        <Plus /> Criar neste dia
      </Button>
    </div>
  )
}
