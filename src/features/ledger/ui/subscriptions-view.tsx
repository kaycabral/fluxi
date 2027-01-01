'use client'

import { dueDateLabel, monthLabel } from '@/features/ledger/core/format'
import { RECURRENCE_LABELS } from '@/features/ledger/core/labels'
import { landingDate } from '@/features/ledger/core/payments'
import {
  originLabel,
  subscriptionsOf,
  type Subscription,
} from '@/features/ledger/core/subscriptions'
import { displayName } from '@/features/ledger/core/text-case'
import { targetFor, type LedgerData } from '@/features/ledger/core/view'
import { List, PageHeader } from '@cbrl/design'
import { Plus, Sparkles } from 'lucide-react'
import { useMemo } from 'react'
import { EntryAccounts } from './account-mark'
import { EntryMark } from './entry-mark'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'

/**
 * "Assinaturas": the services one can cancel, with what they weigh a month,
 * and the ones that are over. Opening one edits it like any other entry; the
 * other recurrences are in "Transações" and in the calendar.
 */
export function SubscriptionsView({ data, today }: { data: LedgerData; today: string }) {
  const { openEdit, openNew } = useLedgerUi()
  const { items, monthlyCents } = useMemo(() => subscriptionsOf(data, today), [data, today])
  const create = () => openNew({ values: { recurrence: 'monthly', subscription: true } })
  const edit = ({ entry, next }: Subscription) => {
    const overrides = data.overrides.filter((o) => o.entryId === entry.id)
    // One that is over has no occurrence to open: it is edited as a whole.
    openEdit(next === null ? { entry, overrides, month: null } : targetFor(data, next))
  }

  return (
    <>
      <PageHeader
        title="Assinaturas"
        primaryAction={{ label: 'Nova assinatura', icon: Plus, onSelect: create }}
      />
      <List
        items={items}
        getKey={({ entry }) => entry.id}
        section={({ next }) =>
          next === null
            ? { key: 'over', label: 'Encerradas' }
            : {
                key: 'running',
                label: (
                  <span className="flex items-baseline justify-between gap-3">
                    <span>Ativas</span>
                    <span className="text-muted-foreground font-normal">
                      <Money cents={monthlyCents} /> por mês
                    </span>
                  </span>
                ),
              }
        }
        empty={{
          title: 'Nenhuma assinatura ainda',
          description:
            'O Fluxi encontra sozinho as que se repetem nas contas conectadas. Você também pode abrir uma transação e ligar “Assinatura”.',
        }}
        renderItem={(item) => ({
          leading: <EntryMark entry={item.entry} data={data} />,
          title: displayName(item.entry.description),
          linkLabel: displayName(item.entry.description),
          description: (
            <span className="flex min-w-0 flex-col gap-x-3 sm:flex-row">
              <span>{whenLabel(item, today)}</span>
              <span className="flex min-w-0 items-center gap-1">
                {item.entry.repeatSource === 'detected' && (
                  <Sparkles aria-hidden className="text-info size-3 shrink-0" />
                )}
                <span className="truncate">{originLabel(item.entry)}</span>
              </span>
            </span>
          ),
          meta: <EntryAccounts entry={item.entry} data={data} />,
          trailing: <Money cents={item.next?.amountCents ?? item.entry.amountCents} signed />,
          onClick: () => edit(item),
        })}
      />
    </>
  )
}

/** "Próxima em 20/01", or "De mar/26 a jul/26" once it is over. */
function whenLabel({ entry, next, until }: Subscription, today: string): string {
  if (next === null) return `De ${monthLabel(entry.startMonth)} a ${monthLabel(until)}`
  const yearly = entry.recurrence === 'yearly' ? `${RECURRENCE_LABELS.yearly} · ` : ''
  return `${yearly}Próxima em ${dueDateLabel(next.dueOn ?? landingDate(next), today)}`
}
