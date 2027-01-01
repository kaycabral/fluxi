'use client'

import {
  byYield,
  isActive,
  limitUse,
  loanProgress,
  netWorth,
  TIGHT_LIMIT,
  yieldOf,
  type Assets,
  type CardLimit,
  type Investment,
  type Loan,
} from '@/features/assets/core/assets'
import type { Goal } from '@/features/goals/core/goals'
import { accountBalancesOn } from '@/features/ledger/core/dashboard'
import { dueDateLabel, formatPercent, monthLabel } from '@/features/ledger/core/format'
import { addMonths } from '@/features/ledger/core/month'
import type { Landing } from '@/features/ledger/core/occurrence'
import { landingDate } from '@/features/ledger/core/payments'
import type { Account } from '@/features/ledger/core/types'
import { projectWindow, type LedgerData } from '@/features/ledger/core/view'
import { Money } from '@/features/ledger/ui/money'
import {
  cn,
  List,
  ListItemMedia,
  PageHeader,
  StatCard,
  type ListItemDescriptor,
} from '@cbrl/design'
import { CreditCard, HandCoins, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { InvestmentDialog } from './investment-dialog'
import { rateLabel, yieldLabel } from './labels'

type Row =
  | { kind: 'account'; account: Account; cents: number }
  | { kind: 'card'; account: Account; cents: number; limit: CardLimit | null; bill: Landing | null }
  | { kind: 'investment'; investment: Investment }
  | { kind: 'loan'; loan: Loan }

/** "Patrimônio": everything one owns, less what one owes, and where each part is. */
export function AssetsView({
  data,
  assets,
  goals,
  today,
}: {
  data: LedgerData
  assets: Assets
  goals: readonly Goal[]
  today: string
}) {
  const [opened, setOpened] = useState<Investment | null>(null)
  const { rows, totals } = useMemo(() => model(data, assets, today), [data, assets, today])
  return (
    <>
      <PageHeader title="Patrimônio" />
      <section aria-label="Resumo" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Patrimônio"
          info="Contas e investimentos menos as dívidas, hoje."
          value={<Money cents={totals.totalCents} tone />}
        />
        <StatCard
          label="Contas"
          info="O saldo de hoje das contas, sem cartões nem investimentos. Nas conectadas é o saldo do banco; nas manuais, o que você lançou."
          value={<Money cents={totals.accountsCents} tone />}
        />
        <StatCard
          label="Investimentos"
          info="O valor atual que o banco informa de cada investimento, mais o saldo das contas de investimento."
          value={<Money cents={totals.investedCents} />}
        />
        <StatCard
          label="Dívidas"
          info="O que você deve hoje: o saldo dos cartões e o que falta dos empréstimos."
          value={<Money cents={0 - totals.debtCents} tone />}
        />
      </section>
      <List
        items={rows}
        getKey={keyOf}
        section={sectionOf}
        empty={{
          title: 'Nada por aqui ainda',
          description:
            'As contas, os investimentos e os empréstimos dos bancos conectados aparecem aqui sozinhos.',
        }}
        renderItem={(row) => ({
          ...describe(row, data, today),
          ...(row.kind === 'investment' && isActive(row.investment)
            ? {
                linkLabel: row.investment.name,
                meta: goals.find((g) => g.id === row.investment.goalId)?.name,
                onClick: () => setOpened(row.investment),
              }
            : {}),
        })}
      />
      {opened !== null && (
        <InvestmentDialog
          investment={opened}
          goals={goals}
          today={today}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  )
}

/** The rows, section by section, and the totals above them. */
function model(data: LedgerData, assets: Assets, today: string) {
  const month = today.slice(0, 7)
  const results = projectWindow(data, month, addMonths(month, 1))
  const current = results[0]
  const balances =
    current === undefined ? {} : accountBalancesOn(current, Number(today.slice(8, 10)))
  const open = data.accounts.filter((a) => !a.archived)
  const landings = results.flatMap((r) => r.landings)
  const billOf = (id: string) =>
    landings.find(
      (l) =>
        l.entry.repeatSource === 'bill' && l.entry.toAccountId === id && landingDate(l) >= today,
    ) ?? null
  const investments = byYield(assets.investments)
  const rows: Row[] = [
    ...open
      .filter((a) => a.type !== 'credit')
      .map((account) => ({ kind: 'account', account, cents: balances[account.id] ?? 0 }) as const)
      .sort((a, b) => b.cents - a.cents),
    ...open
      .filter((a) => a.type === 'credit')
      .map((account): Row => ({
        kind: 'card',
        account,
        cents: balances[account.id] ?? 0,
        limit: assets.cards.find((c) => c.accountId === account.id) ?? null,
        bill: billOf(account.id),
      })),
    ...investments.filter(isActive).map((investment): Row => ({ kind: 'investment', investment })),
    ...assets.loans.filter((l) => !l.settled).map((loan): Row => ({ kind: 'loan', loan })),
    ...investments
      .filter((i) => !isActive(i))
      .map((investment): Row => ({ kind: 'investment', investment })),
    ...assets.loans.filter((l) => l.settled).map((loan): Row => ({ kind: 'loan', loan })),
  ]
  return { rows, totals: netWorth(balances, data.accounts, assets) }
}

function keyOf(row: Row): string {
  if (row.kind === 'investment') return row.investment.id
  return row.kind === 'loan' ? row.loan.id : row.account.id
}

function sectionOf(row: Row): { key: string; label: string } {
  switch (row.kind) {
    case 'account':
      return { key: 'accounts', label: 'Contas' }
    case 'card':
      return { key: 'cards', label: 'Cartões de crédito' }
    case 'investment':
      return isActive(row.investment)
        ? { key: 'investments', label: 'Investimentos, por rendimento' }
        : { key: 'redeemed', label: 'Investimentos resgatados' }
    case 'loan':
      return row.loan.settled
        ? { key: 'settled', label: 'Empréstimos quitados' }
        : { key: 'loans', label: 'Empréstimos' }
  }
}

function describe(row: Row, data: LedgerData, today: string): ListItemDescriptor {
  switch (row.kind) {
    case 'account':
      return {
        leading: <Icon icon={Wallet} />,
        title: row.account.name,
        description: data.banks.find((b) => b.id === row.account.bankId)?.name,
        trailing: <Money cents={row.cents} />,
      }
    case 'card':
      return {
        leading: <Icon icon={CreditCard} />,
        title: row.account.name,
        description: <CardDetails limit={row.limit} bill={row.bill} today={today} />,
        trailing: <Money cents={row.cents} />,
      }
    case 'investment':
      return describeInvestment(row.investment, today)
    case 'loan':
      return {
        leading: <Icon icon={HandCoins} />,
        title: row.loan.name,
        description: <LoanDetails loan={row.loan} />,
        trailing: <Money cents={row.loan.settled ? 0 : -row.loan.remainingCents} />,
        trailingHint: row.loan.settled ? undefined : 'dívida hoje',
      }
  }
}

function describeInvestment(investment: Investment, today: string): ListItemDescriptor {
  const { name, institution, firstOn, lastOn, dueOn, profitCents, balanceCents } = investment
  const active = isActive(investment)
  const dates = active
    ? [dueOn === null ? null : `Vence em ${dueDateLabel(dueOn, today)}`]
    : [
        firstOn === null || lastOn === null
          ? null
          : `De ${dueDateLabel(firstOn, today)} a ${dueDateLabel(lastOn, today)}`,
      ]
  return {
    leading: <Icon icon={TrendingUp} />,
    title: name,
    description: (
      <Lines lines={[[institution, rateLabel(investment), ...dates], [yieldText(investment)]]} />
    ),
    trailing: active ? <Money cents={balanceCents} /> : <Money cents={profitCents} signed />,
  }
}

function CardDetails({
  limit,
  bill,
  today,
}: {
  limit: CardLimit | null
  bill: Landing | null
  today: string
}) {
  const use = limit === null ? null : limitUse(limit)
  return (
    <span className="grid gap-1 whitespace-normal">
      {bill !== null && (
        <span>
          Próxima fatura: <Money cents={Math.abs(bill.amountCents)} /> em{' '}
          {dueDateLabel(landingDate(bill), today)}
        </span>
      )}
      {limit !== null && use !== null && (
        <>
          <span>
            {formatPercent(use)} do limite usado, <Money cents={limit.availableCents} /> livres
          </span>
          <Bar share={use} className={use > TIGHT_LIMIT ? 'bg-warning' : 'bg-interactive'} />
        </>
      )}
      {bill === null && use === null && 'Sem fatura prevista'}
    </span>
  )
}

function LoanDetails({ loan }: { loan: Loan }) {
  const progress = loanProgress(loan)
  const parts = [
    loan.institution,
    loan.payroll ? 'Descontado em folha' : null,
    loan.yearlyCost === null ? null : `Custo de ${formatPercent(loan.yearlyCost)} ao ano`,
  ]
  const paid = progress !== null && `${loan.installmentsPaid} de ${loan.installmentsTotal} parcelas`
  return (
    <span className="grid gap-1 whitespace-normal">
      <Lines lines={[parts]} />
      <LoanAmounts loan={loan} />
      {paid && (
        <span>
          {paid} pagas
          {!loan.settled && loan.installmentCents !== null && (
            <>
              , de <Money cents={loan.installmentCents} />
            </>
          )}
          {!loan.settled &&
            loan.endsOn !== null &&
            ` · termina em ${monthLabel(loan.endsOn.slice(0, 7))}`}
        </span>
      )}
      {!loan.settled && loan.installmentsOverdue > 0 && (
        <span>Em atraso no banco: {loan.installmentsOverdue}</span>
      )}
      {!loan.settled && progress !== null && <Bar share={progress} className="bg-interactive" />}
    </span>
  )
}

/** What was borrowed beside what was already paid, to weigh an offer to settle it. */
function LoanAmounts({ loan: { contractCents, paidCents, settled } }: { loan: Loan }) {
  if (contractCents <= 0) return null
  const left = paidCents === null ? 0 : contractCents - paidCents
  return (
    <>
      <span>
        Contratado <Money cents={contractCents} className="text-foreground" />
        {paidCents !== null && (
          <>
            {' '}
            · já pago <Money cents={paidCents} className="text-foreground" />
          </>
        )}
      </span>
      {!settled && left > 0 && (
        <span>
          Do valor contratado, faltam <Money cents={left} className="text-foreground" />
        </span>
      )}
    </>
  )
}

/** "Rendeu 3,2% (13,1% ao ano)", or null when there is no telling. */
function yieldText(investment: Investment): string | null {
  const label = yieldLabel(yieldOf(investment))
  return label === null ? null : `Rendeu ${label}`
}

/** Each line's known parts, joined by "·". */
function Lines({ lines }: { lines: readonly (readonly (string | null)[])[] }) {
  return (
    <span className="grid whitespace-normal">
      {lines
        .map((parts) => parts.filter((part) => part !== null && part !== '').join(' · '))
        .filter((line) => line !== '')
        .map((line) => (
          <span key={line}>{line}</span>
        ))}
    </span>
  )
}

/** A share drawn; the text beside it says it. */
function Bar({ share, className }: { share: number; className: string }) {
  return (
    <span aria-hidden className="bg-muted block h-1.5 max-w-60 overflow-hidden rounded-full">
      <span
        className={cn('block h-full rounded-full', className)}
        style={{ width: `${share * 100}%` }}
      />
    </span>
  )
}

function Icon({ icon: Glyph }: { icon: LucideIcon }) {
  return (
    <ListItemMedia>
      <Glyph aria-hidden className="text-muted-foreground size-5" />
    </ListItemMedia>
  )
}
