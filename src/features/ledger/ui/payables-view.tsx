'use client'

import { formatMoney, shortDate } from '@/features/ledger/core/format'
import type { Month } from '@/features/ledger/core/month'
import { groupPayables, landingDate, type PayableGroup } from '@/features/ledger/core/payments'
import { displayName } from '@/features/ledger/core/text-case'
import { projectWindow, targetFor, type LedgerData } from '@/features/ledger/core/view'
import { cn, EmptyState, Label, List, Switch, Typography } from '@cbrl/design'
import { useMemo, useState } from 'react'
import { EntryAccounts } from './account-mark'
import { EntryMark } from './entry-mark'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'
import { PayButton, UnpayButton } from './paid-controls'

type Props = {
  data: LedgerData
  window: { from: Month; to: Month }
  /** `YYYY-MM-DD`. */
  today: string
}

function GroupTotals({ group }: { group: PayableGroup }) {
  const parts = [
    group.expenseCents > 0 && `Saídas ${formatMoney(group.expenseCents)}`,
    group.incomeCents > 0 && `Entradas ${formatMoney(group.incomeCents)}`,
    group.transferCents > 0 && `Transferências ${formatMoney(group.transferCents)}`,
  ].filter((p) => p !== false)
  return <p className="text-muted-foreground text-sm">{parts.join(' · ')}</p>
}

function GroupSection({ group, data }: { group: PayableGroup; data: LedgerData }) {
  const { openEdit } = useLedgerUi()
  const headingId = `payables-${group.key}`
  return (
    <section aria-labelledby={headingId} className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Typography
          variant="section"
          as="h2"
          id={headingId}
          className={cn(group.key === 'overdue' && 'text-destructive')}
        >
          {group.label} <span className="text-muted-foreground">({group.items.length})</span>
        </Typography>
        <GroupTotals group={group} />
      </div>
      <List
        aria-labelledby={headingId}
        items={group.items}
        getKey={({ landing }, index) => `${landing.entry.id}-${landing.competence}-${index}`}
        renderItem={({ landing, status, payment }) => {
          const { entry } = landing
          const category = data.categories.find((c) => c.id === entry.categoryId)?.name
          const isTransfer = entry.kind === 'transfer'
          const dueDate = landing.dueOn ?? landingDate(landing)
          return {
            leading: <EntryMark entry={entry} data={data} />,
            title: displayName(entry.description),
            description: (
              <>
                <span className={cn('tabular-nums', status === 'overdue' && 'text-destructive')}>
                  {shortDate(dueDate.slice(0, 7), Number(dueDate.slice(8)))}
                </span>
                <span className="px-0.5 sm:px-1.5">·</span>
                <span className="sm:hidden">
                  <EntryAccounts entry={entry} data={data} named={false} />
                </span>
                <span className="max-sm:hidden">
                  <EntryAccounts entry={entry} data={data} />
                </span>
                {/* Phones: a line of its own, beside the amount there is no room for it. */}
                {category !== undefined && (
                  <>
                    <span className="px-1.5 max-sm:hidden">·</span>
                    <span className="max-sm:block max-sm:truncate">{category}</span>
                  </>
                )}
              </>
            ),
            stackTrailing: true,
            trailing: (
              <Money
                cents={isTransfer ? Math.abs(landing.amountCents) : landing.amountCents}
                signed={!isTransfer}
              />
            ),
            trailingHint:
              payment === null
                ? undefined
                : `em ${shortDate(payment.paidOn.slice(0, 7), Number(payment.paidOn.slice(8)))}`,
            actions:
              payment === null ? (
                <PayButton landing={landing} />
              ) : (
                <UnpayButton landing={landing} />
              ),
            onClick: () => openEdit(targetFor(data, landing)),
          }
        }}
      />
    </section>
  )
}

/** "A pagar": unpaid occurrences by urgency, one click to mark them paid/received. */
export function PayablesView({ data, window, today }: Props) {
  const [includePaid, setIncludePaid] = useState(false)
  const landings = useMemo(
    () => projectWindow(data, window.from, window.to).flatMap((m) => m.landings),
    [data, window.from, window.to],
  )
  const groups = groupPayables(landings, data.payments, today, { includePaid })

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2">
          <Switch id="show-paid" checked={includePaid} onCheckedChange={setIncludePaid} />
          <Label htmlFor="show-paid">Mostrar também os pagos deste mês</Label>
        </div>
      </div>
      {groups.length === 0 ? (
        <EmptyState
          title="Nada a pagar por enquanto"
          description="Contas e recebimentos até o fim do próximo mês aparecem aqui conforme a data chega."
        />
      ) : (
        groups.map((group) => <GroupSection key={group.key} group={group} data={data} />)
      )}
    </>
  )
}
