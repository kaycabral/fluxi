'use client'

import { decisionAccountIds } from '@/features/ledger/core/account-filter'
import { dayHeading, formatMoney, monthTitle } from '@/features/ledger/core/format'
import { paymentStatus } from '@/features/ledger/core/payments'
import { dailyBalance, type DailyRow, type MonthResult } from '@/features/ledger/core/projection'
import { landingDay } from '@/features/ledger/core/search'
import { displayName } from '@/features/ledger/core/text-case'
import { targetFor, type LedgerData } from '@/features/ledger/core/view'
import { Badge, Banner, Button, cn, List, StatCard, Typography } from '@cbrl/design'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { EntryAccounts } from './account-mark'
import { EntryMark } from './entry-mark'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'
import { PaidCheckbox } from './paid-controls'
import { AccountSelect } from './selects'

/** A month's occurrences day by day, with the balance after each; filter by account to test it alone. */
export function MonthDetail({ result, data }: { result: MonthResult; data: LedgerData }) {
  const { openNew, openEdit, refs } = useLedgerUi()
  const [filter, setFilter] = useState('')

  const shown = decisionAccountIds(filter, data.accounts)
  // The new entry goes to the account on the screen, when there is only one.
  const onlyAccount = filter !== '' && shown.length === 1 ? { accountId: shown[0] } : undefined
  const daily = dailyBalance(result, shown)
  const firstNegative = daily.rows.find((r) => r.balanceAfterCents < 0)
  const headingId = `month-detail-${result.month}`

  return (
    <section aria-labelledby={headingId} className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Typography variant="section" as="h2" id={headingId}>
          {monthTitle(result.month)} dia a dia
        </Typography>
        <div className="flex flex-wrap items-center gap-2">
          <AccountSelect
            aria-label="Conta"
            className="w-56"
            banks={data.banks}
            accounts={data.accounts.filter((a) => !a.archived)}
            withBanks
            allLabel="Todas as contas"
            value={filter}
            onValueChange={setFilter}
          />
          <Button
            variant="outline"
            onClick={() => openNew({ month: result.month, values: onlyAccount })}
          >
            <Plus /> Nova transação
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Começa com" value={<Money cents={daily.openingCents} tone />} />
        <StatCard
          label="Menor saldo"
          value={<Money cents={daily.minBalanceCents} tone />}
          hint={`No dia ${daily.minDay}`}
        />
        <StatCard label="Termina com" value={<Money cents={daily.closingCents} tone />} />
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
        getKey={({ landing }, index) => `${landing.entry.id}-${index}`}
        section={({ landing }) => {
          const day = landingDay(landing)
          return { key: day, label: dayHeading(day, refs.today) }
        }}
        renderItem={(row) => {
          const { landing } = row
          const { entry } = landing
          const category = data.categories.find((c) => c.id === entry.categoryId)
          const status = paymentStatus(landing, data.payments, refs.today)
          return {
            leading: <EntryMark entry={entry} data={data} />,
            title: displayName(entry.description),
            badge: status === 'overdue' && <Badge variant="destructive">Atrasada</Badge>,
            description: (
              <span className="flex min-w-0 items-center gap-1.5">
                <EntryAccounts entry={entry} data={data} />
                <span className="truncate">
                  {entry.kind === 'transfer' ? 'Transferência' : category?.name}
                </span>
              </span>
            ),
            stackTrailing: true,
            trailing: <Money cents={row.effectCents} signed />,
            trailingHint: (
              <span className={cn(row.balanceAfterCents < 0 && 'text-destructive')}>
                Saldo {formatMoney(row.balanceAfterCents)}
              </span>
            ),
            tint: cn(row.balanceAfterCents === daily.minBalanceCents && 'bg-warning-muted'),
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
