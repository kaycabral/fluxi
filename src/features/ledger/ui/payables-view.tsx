'use client'

import { accountLabel } from '@/features/ledger/core/account-filter'
import { formatMoney, shortDate } from '@/features/ledger/core/format'
import { budgetGroupTint } from '@/features/ledger/core/labels'
import type { Month } from '@/features/ledger/core/month'
import { groupPayables, type PayableGroup } from '@/features/ledger/core/payments'
import {
  installmentLabel,
  projectWindow,
  targetFor,
  type LedgerData,
} from '@/features/ledger/core/view'
import { Badge, cn, EmptyState, Label, List, Switch, Typography } from '@cbrl/design'
import { useMemo, useState } from 'react'
import { CategoryIcon } from './category-icon'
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
  const label = (id: string | null) => accountLabel(id, data.accounts, data.banks)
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
        getKey={({ landing }, index) =>
          `${landing.entry.id}-${landing.competence}-${landing.part?.id ?? 'whole'}-${index}`
        }
        renderItem={({ landing, status, payment }) => {
          const { entry } = landing
          const installment = installmentLabel(landing)
          const isTransfer = entry.kind === 'transfer'
          return {
            leading: (
              <CategoryIcon
                categoryId={entry.categoryId}
                kind={entry.kind}
                categories={data.categories}
              />
            ),
            title: entry.description,
            badge: (
              <span className="hidden gap-1 sm:flex">
                {landing.part !== null && <Badge variant="outline">{landing.part.label}</Badge>}
                {installment !== null && <Badge variant="outline">{installment}</Badge>}
              </span>
            ),
            description: (
              <>
                <span className={cn('font-mono', status === 'overdue' && 'text-destructive')}>
                  {shortDate(landing.month, landing.day)}
                </span>
                {' · '}
                {isTransfer
                  ? `${label(entry.accountId)} → ${label(entry.toAccountId)}`
                  : label(entry.accountId)}
              </>
            ),
            stackTrailing: true,
            trailing: (
              <Money
                cents={isTransfer ? Math.abs(landing.amountCents) : landing.amountCents}
                signed={!isTransfer}
                tone={!isTransfer}
              />
            ),
            trailingHint:
              payment === null
                ? undefined
                : `em ${shortDate(payment.paidOn.slice(0, 7), Number(payment.paidOn.slice(8)))}`,
            tint: budgetGroupTint(entry.budgetGroup, data.budgetGroups),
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
