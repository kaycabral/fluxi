'use client'

import { accountLabel, decisionAccountIds } from '@/features/ledger/core/account-filter'
import { dayHeading, formatMoney, monthLabel } from '@/features/ledger/core/format'
import { budgetGroupTint } from '@/features/ledger/core/labels'
import { paymentStatus } from '@/features/ledger/core/payments'
import { dailyBalance, type DailyRow, type MonthResult } from '@/features/ledger/core/projection'
import { landingDay } from '@/features/ledger/core/search'
import { installmentLabel, targetFor, type LedgerData } from '@/features/ledger/core/view'
import { Badge, Banner, Button, cn, List, StatCard, Typography } from '@cbrl/design'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { CategoryIcon } from './category-icon'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'
import { PaidCheckbox } from './paid-controls'
import { AccountSelect } from './selects'

/** A month's occurrences day by day, with the balance after each; filter by account to test it alone. */
export function MonthDetail({ result, data }: { result: MonthResult; data: LedgerData }) {
  const { openNew, openEdit, refs } = useLedgerUi()
  const [filter, setFilter] = useState('')

  const daily = dailyBalance(result, decisionAccountIds(filter, data.accounts))
  const firstNegative = daily.rows.find((r) => r.balanceAfterCents < 0)
  const label = (id: string | null) => accountLabel(id, data.accounts, data.banks)
  const headingId = `month-detail-${result.month}`

  return (
    <section aria-labelledby={headingId} className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Typography variant="section" as="h2" id={headingId}>
          {monthLabel(result.month)} dia a dia
        </Typography>
        <div className="flex flex-wrap items-center gap-2">
          <AccountSelect
            aria-label="Conta"
            className="w-56"
            banks={data.banks}
            accounts={data.accounts}
            withBanks
            allLabel="Todas as contas"
            value={filter}
            onValueChange={setFilter}
          />
          <Button variant="outline" onClick={() => openNew({ month: result.month })}>
            <Plus /> Nova transação
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Começa com" value={<Money cents={daily.openingCents} />} />
        <StatCard
          label="Menor saldo"
          value={
            <Money
              cents={daily.minBalanceCents}
              className={cn(daily.minBalanceCents < 0 && 'text-destructive')}
            />
          }
          hint={`no dia ${daily.minDay}`}
        />
        <StatCard label="Termina com" value={<Money cents={daily.closingCents} />} />
      </div>
      {firstNegative !== undefined && (
        <Banner tone="destructive">
          O saldo fica negativo no dia {firstNegative.landing.day}. Experimente mudar o dia de
          alguma saída.
        </Banner>
      )}
      <List<DailyRow>
        aria-labelledby={headingId}
        items={daily.rows}
        empty={{ title: 'Nenhuma transação neste mês.' }}
        getKey={({ landing }, index) =>
          `${landing.entry.id}-${landing.part?.id ?? 'whole'}-${index}`
        }
        section={({ landing }) => {
          const day = landingDay(landing)
          return { key: day, label: dayHeading(day, refs.today) }
        }}
        renderItem={(row) => {
          const { landing } = row
          const { entry } = landing
          const installment = installmentLabel(landing)
          const category = data.categories.find((c) => c.id === entry.categoryId)
          const status = paymentStatus(landing, data.payments, refs.today)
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
              <span className="flex gap-1">
                {landing.part !== null && (
                  <Badge variant="outline" className="max-sm:hidden">
                    {landing.part.label}
                  </Badge>
                )}
                {installment !== null && (
                  <Badge variant="outline" className="max-sm:hidden">
                    {installment}
                  </Badge>
                )}
                {status === 'overdue' && <Badge variant="destructive">Atrasada</Badge>}
              </span>
            ),
            description:
              entry.kind === 'transfer'
                ? `${label(entry.accountId)} → ${label(entry.toAccountId)} · transferência`
                : [label(entry.accountId), category?.name].filter(Boolean).join(' · '),
            stackTrailing: true,
            trailing: <Money cents={row.effectCents} signed tone />,
            trailingHint: (
              <span className={cn(row.balanceAfterCents < 0 && 'text-destructive')}>
                saldo {formatMoney(row.balanceAfterCents)}
              </span>
            ),
            tint: cn(
              budgetGroupTint(entry.budgetGroup, data.budgetGroups),
              row.balanceAfterCents === daily.minBalanceCents && 'bg-warning-muted',
            ),
            actions: <PaidCheckbox landing={landing} paid={status === 'paid'} />,
            onClick: () => openEdit(targetFor(data, landing)),
          }
        }}
      />
      <p className="text-muted-foreground text-xs">
        Escolha uma conta para ver se ela aguenta o mês sozinha.
      </p>
    </section>
  )
}
