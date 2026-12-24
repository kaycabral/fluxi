'use client'

import { accountLabel } from '@/features/ledger/core/account-filter'
import { dueDateLabel } from '@/features/ledger/core/format'
import { budgetGroupTint } from '@/features/ledger/core/labels'
import {
  BILLS_COUNT_CLASS,
  BILLS_PREVIEW,
  BILLS_TABS_CLASS,
  groupPayables,
  payablesWindow,
  type PayableGroup,
  type PayableGroupKey,
} from '@/features/ledger/core/payments'
import {
  installmentLabel,
  projectWindow,
  targetFor,
  type LedgerData,
} from '@/features/ledger/core/view'
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  EmptyState,
  Tabs,
  TabsContent,
  TabsCount,
  TabsList,
  TabsTrigger,
} from '@cbrl/design'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CategoryIcon } from '../category-icon'
import { useLedgerUi } from '../ledger-shell'
import { Money } from '../money'
import { PayButton } from '../paid-controls'

const TABS = [
  { key: 'overdue', label: 'Atrasadas', empty: 'Nada atrasado.' },
  { key: 'next7', label: '7 dias', empty: 'Nada vence nos próximos 7 dias.' },
  { key: 'restOfMonth', label: 'Este mês', empty: 'Nada mais até o fim do mês.' },
  { key: 'nextMonth', label: 'Próximo mês', empty: 'Nada previsto para o próximo mês.' },
] as const satisfies readonly { key: PayableGroupKey; label: string; empty: string }[]

type TabKey = (typeof TABS)[number]['key']

/** The tab to open first: overdue when there is any, else the next 7 days, else the first with items. */
export function initialTab(groups: readonly Pick<PayableGroup, 'key'>[]): TabKey {
  const has = (key: TabKey) => groups.some((g) => g.key === key)
  if (has('overdue')) return 'overdue'
  if (has('next7')) return 'next7'
  return TABS.find((t) => has(t.key))?.key ?? 'next7'
}

function BillList({
  group,
  data,
  today,
}: {
  group: PayableGroup
  data: LedgerData
  today: string
}) {
  const { openEdit } = useLedgerUi()
  const label = (id: string | null) => accountLabel(id, data.accounts, data.banks)
  const pages = Math.max(1, Math.ceil(group.items.length / BILLS_PREVIEW))
  const [rawPage, setPage] = useState(0)
  // Paying shrinks the list: never stay past its last page.
  const page = Math.min(rawPage, pages - 1)
  const from = page * BILLS_PREVIEW
  const shown = group.items.slice(from, from + BILLS_PREVIEW)
  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-border @container divide-y">
        {shown.map(({ landing, date }) => {
          const { entry } = landing
          const installment = installmentLabel(landing)
          return (
            <li
              key={`${entry.id}:${landing.competence}:${landing.part?.id ?? ''}`}
              className={cn(
                '-mx-2 flex items-center gap-2 px-2 py-2',
                budgetGroupTint(entry.budgetGroup, data.budgetGroups),
              )}
            >
              <CategoryIcon
                categoryId={entry.categoryId}
                kind={entry.kind}
                categories={data.categories}
                className="size-7 rounded-md text-sm [&_svg]:size-3.5"
              />
              <span
                className={cn(
                  'w-14 shrink-0 text-xs tabular-nums',
                  group.key === 'overdue'
                    ? 'text-destructive font-medium'
                    : 'text-muted-foreground',
                )}
              >
                {dueDateLabel(date, today)}
              </span>
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => openEdit(targetFor(data, landing))}
              >
                <span className="block truncate text-sm">
                  {entry.description}
                  {installment !== null && (
                    <span className="text-muted-foreground"> · {installment}</span>
                  )}
                  {landing.part !== null && (
                    <span className="text-muted-foreground"> · {landing.part.label}</span>
                  )}
                </span>
                <span className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted-foreground min-w-0 truncate">
                    {entry.kind === 'transfer'
                      ? `${label(entry.accountId)} → ${label(entry.toAccountId)}`
                      : label(entry.accountId)}
                  </span>
                  {entry.kind === 'transfer' ? (
                    <Money cents={Math.abs(landing.amountCents)} className="shrink-0" />
                  ) : (
                    <Money cents={landing.amountCents} tone className="shrink-0" />
                  )}
                </span>
              </button>
              <div className="shrink-0">
                <PayButton landing={landing} />
              </div>
            </li>
          )
        })}
      </ul>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs tabular-nums">
          {from + 1}–{from + shown.length} de {group.items.length}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Anteriores"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Próximas"
            disabled={page === pages - 1}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * "Contas": the unpaid occurrences by urgency in one widget, one tab
 * per window (each with its count, overdue in red), opening on the most
 * urgent one that has anything. Paying is one click.
 */
export function UpcomingBills({
  data,
  today,
  className,
}: {
  /** The bills' own rows (`loadBills`); null = they could not be read. */
  data: LedgerData | null
  today: string
  className?: string
}) {
  const groups = useMemo(() => {
    if (data === null) return []
    const window = payablesWindow(today.slice(0, 7))
    const landings = projectWindow(data, window.from, window.to).flatMap((m) => m.landings)
    return groupPayables(landings, data.payments, today)
  }, [data, today])
  if (data === null) {
    // Never "Nada atrasado" when nobody knows.
    return (
      <Card className={cn('min-w-0', className)}>
        <CardHeader>
          <CardTitle asChild>
            <h2>Contas</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState
            title="Não deu para carregar as contas"
            description="Recarregue a página para tentar de novo."
          />
        </CardContent>
      </Card>
    )
  }
  const byKey = new Map(groups.map((g) => [g.key, g]))

  return (
    // No inner scroll (it doubled the page's): pages of a few rows, with arrows.
    <Card className={cn('min-w-0', className)}>
      <CardHeader>
        <CardTitle asChild>
          <h2>Contas</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue={initialTab(groups)} className="gap-3">
          <TabsList variant="line" className={BILLS_TABS_CLASS}>
            {TABS.map((tab) => {
              const count = byKey.get(tab.key)?.items.length ?? 0
              return (
                <TabsTrigger key={tab.key} value={tab.key}>
                  {tab.label}
                  {/* Always there (0 too): the tabs keep their width as the data loads. */}
                  <TabsCount tone={tab.key === 'overdue' && count > 0 ? 'destructive' : 'default'}>
                    <span className={BILLS_COUNT_CLASS}>{count}</span>
                  </TabsCount>
                </TabsTrigger>
              )
            })}
          </TabsList>
          {TABS.map((tab) => {
            const group = byKey.get(tab.key)
            return (
              <TabsContent key={tab.key} value={tab.key}>
                {group === undefined ? (
                  <EmptyState title={tab.empty} />
                ) : (
                  <BillList group={group} data={data} today={today} />
                )}
              </TabsContent>
            )
          })}
        </Tabs>
      </CardContent>
    </Card>
  )
}
