'use client'

import { netWorth, NO_ASSETS, type Assets } from '@/features/assets/core/assets'
import type { ConnectionHealth } from '@/features/bank-feed/core/health'
import {
  budgetGroupCell,
  hasIncome,
  lightSummary,
  visibleBudgetGroups,
  type BudgetMonth,
} from '@/features/ledger/core/budget'
import { capitalize } from '@/features/ledger/core/calendar-views'
import {
  accountBalancesOn,
  balanceSnapshot,
  bankBalancesOn,
  monthEndBalances,
  monthTotalsOf,
  withConnectedBanks,
  type MonthBalance,
} from '@/features/ledger/core/dashboard'
import { monthLabel, monthLongLabel, monthTitle } from '@/features/ledger/core/format'
import { GROUP_DOT_CLASSES } from '@/features/ledger/core/labels'
import { addMonths, type Month } from '@/features/ledger/core/month'
import {
  activeFilters,
  budgetGroupMonthQuery,
  EMPTY_SEARCH_QUERY,
  parseAccountsQuery,
  searchAccountIds,
  searchParamsOf,
  type AccountsQuery,
  type SearchQuery,
} from '@/features/ledger/core/search'
import type { BudgetGroup, BudgetVersion } from '@/features/ledger/core/types'
import {
  narrowToAccounts,
  projectWindow,
  type LedgerData,
  type LedgerRows,
} from '@/features/ledger/core/view'
import { setUrlQuery, useUrlQuery } from '@/hooks/use-url-query'
import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  cn,
  EmptyState,
  PageHeader,
  StatCard,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  type StatTrend,
} from '@cbrl/design'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import Link from 'next/link'
import { useDeferredValue, useMemo, type ComponentProps } from 'react'
import { BUDGET_WINDOW, TrafficLight, useBudgetMonth } from '../budget/traffic-light'
import { HistoryStatus } from '../history-status'
import { HideValuesProvider, Money, useHideValuesPreference, useMoneyFormat } from '../money'
import { useRememberedFilters } from '../saved-filters'
import { SearchFiltersMenu } from '../search-filters-menu'
import { TransactionsLink } from '../transactions-link'
import { UnclassifiedLink } from '../unclassified-link'
import { useMonthsHistory } from '../use-ledger-history'
import { BankAvatars } from './bank-avatars'
import { Heading } from './heading'
import { UpcomingBills } from './upcoming-bills'
import { Warnings } from './warnings'

function Stat({
  label,
  cents,
  ...props
}: { cents: number } & Omit<ComponentProps<typeof StatCard>, 'value'>) {
  return <StatCard label={label} value={<Money cents={cents} tone />} {...props} />
}

/** A balance change as the stat card's trend line: the arrow tells the direction, with no color. */
export function deltaTrend(cents: number, label: string): StatTrend {
  if (cents < 0) return { direction: 'down', tone: 'neutral', label }
  if (cents > 0) return { direction: 'up', tone: 'neutral', label }
  return { direction: 'flat', tone: 'neutral', label }
}

/** Month-end balance of the next 12 months as bars (red below zero). */
function BalanceChart({ balances, today }: { balances: MonthBalance[]; today: Month }) {
  const values = balances.map((b) => b.closingCents)
  // Each side of the zero line takes height in proportion to its largest bar, so a small
  // negative month no longer reserves half the chart.
  const up = Math.max(0, ...values)
  const down = Math.max(0, ...values.map((v) => -v))
  const { money } = useMoneyFormat()
  return (
    <TooltipProvider>
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div
          className="flex min-h-0 flex-1 items-stretch gap-1"
          role="img"
          aria-label={balances
            .map((b) => `${monthTitle(b.month)}: ${money(b.closingCents)}`)
            .join('; ')}
        >
          {balances.map((b) => {
            const cents = b.closingCents
            const height = `${(Math.abs(cents) / (cents > 0 ? up : down)) * 100}%`
            return (
              <Tooltip key={b.month}>
                <TooltipTrigger asChild>
                  <div className="flex min-w-0 flex-1 flex-col">
                    {/* Upper half: positive bars grow up from the zero line. */}
                    <div className="flex items-end" style={{ flexGrow: up, flexBasis: 0 }}>
                      {cents > 0 && (
                        <div
                          className={cn(
                            'bg-interactive/40 min-h-1 w-full rounded-t-sm',
                            b.month === today && 'bg-interactive',
                          )}
                          style={{ height }}
                        />
                      )}
                    </div>
                    <div className="bg-border h-px" />
                    <div className="flex items-start" style={{ flexGrow: down, flexBasis: 0 }}>
                      {cents < 0 && (
                        <div
                          className="bg-destructive/80 min-h-1 w-full rounded-b-sm"
                          style={{ height }}
                        />
                      )}
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent>
                  Fim de {monthLabel(b.month)}: {money(b.closingCents)}
                </TooltipContent>
              </Tooltip>
            )
          })}
        </div>
        <div className="text-muted-foreground flex gap-1 text-xs">
          {balances.map((b) => (
            <span
              key={b.month}
              className={cn(
                'min-w-0 flex-1 truncate text-center',
                b.month === today && 'text-foreground font-medium',
              )}
            >
              {monthTitle(b.month).slice(0, 3)}
            </span>
          ))}
        </div>
      </div>
    </TooltipProvider>
  )
}

/** Share of the target already planned, capped at 100% (any spending against a 0% target fills it). */
function fillOf(plannedCents: number, targetCents: number): number {
  if (targetCents > 0) return Math.min(1, plannedCents / targetCents)
  return plannedCents > 0 ? 1 : 0
}

const BAR_ALERT = { warn: 'bg-warning', bad: 'bg-destructive' } as const

/** Each budget group this month: planned spending against the target of the version in force. */
function BudgetGroupsThisMonth({
  budgetGroups,
  month,
  filter,
}: {
  budgetGroups: readonly BudgetGroup[]
  month: BudgetMonth
  filter: AccountsQuery
}) {
  const label = `Grupos em ${monthLabel(month.month)}`
  const { money, amount } = useMoneyFormat()
  if (month.version === null) {
    return (
      <EmptyState
        title="Sem metas para este mês"
        description="Crie uma versão do orçamento que valha a partir deste mês."
      />
    )
  }
  return (
    <ul className="grid gap-3" aria-label={label}>
      {budgetGroups.map((budgetGroup) => {
        const cell = budgetGroupCell(budgetGroup, month)
        const target = cell.targetCents ?? 0
        const fill = fillOf(cell.plannedCents, target)
        return (
          <li key={budgetGroup.key} className="grid gap-1">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    'size-2.5 shrink-0 rounded-xs',
                    GROUP_DOT_CLASSES[budgetGroup.color],
                  )}
                />
                <TransactionsLink
                  query={{ ...budgetGroupMonthQuery(budgetGroup.key, month.month), ...filter }}
                  aria-label={`${budgetGroup.name}: ver transações de ${monthLabel(month.month)}`}
                  className="truncate underline-offset-4 hover:underline"
                >
                  {budgetGroup.name}
                </TransactionsLink>
              </span>
              <span
                className="text-muted-foreground shrink-0 text-xs tabular-nums"
                aria-label={`${money(cell.plannedCents)} planejado de ${money(target)}`}
                title={`${money(cell.plannedCents)} planejado de ${money(target)}`}
              >
                {amount(cell.plannedCents)} / {amount(target)}
              </span>
            </div>
            <div className="bg-muted h-1.5 overflow-hidden rounded-full">
              <div
                className={cn(
                  'h-full rounded-full',
                  cell.light === 'bad' || cell.light === 'warn'
                    ? BAR_ALERT[cell.light]
                    : GROUP_DOT_CLASSES[budgetGroup.color],
                )}
                style={{ width: `${fill * 100}%` }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** The budget card's line: how many groups are within, near or off target this month. */
function budgetSummary(
  budget: BudgetMonth,
  lights: { good: number; warn: number; bad: number },
  monthName: string,
): string {
  if (budget.version === null) return 'Planejado ÷ renda do mês, por grupo.'
  if (!hasIncome(budget)) return `${monthName}: sem renda prevista, nada a medir.`
  return `${monthName}: ${lights.good} dentro, ${lights.warn} perto e ${lights.bad} fora da meta.`
}

/**
 * "Painel": the quick look. Balance cards, the traffic light of the budget,
 * the bills coming up, the month-end balance ahead and each budget group this month.
 * Over every account, or those of the filters (bank, account), which
 * narrow every card alike.
 */
type DashboardProps = {
  data: LedgerData
  /** What "Contas" lists, read on its own (see `loadBills`); null = it could not be read. */
  bills: LedgerRows | null
  versions: readonly BudgetVersion[]
  /** `YYYY-MM-DD` of the viewer. */
  today: string
  /** Institutions connected in the space with no linked account (shown at R$ 0,00). */
  connectedBanks?: readonly string[]
  /** Connection health per bank id (connected banks only; see `healthByBank`). */
  bankHealth?: Readonly<Record<string, ConnectionHealth>>
  /** Investments, loans and card limits, for the net worth and the warnings. */
  assets?: Assets
  /** Whose filters these are (user and space): they are remembered per owner. */
  filtersOwner?: string
}

/** The dashboard; the eye on the balance card masks every amount (kept in this browser). */
export function DashboardView(props: DashboardProps) {
  const [hidden, setHidden] = useHideValuesPreference()
  const Icon = hidden ? EyeOff : Eye
  const label = hidden ? 'Mostrar valores' : 'Ocultar valores'
  return (
    <HideValuesProvider hidden={hidden}>
      <Dashboard
        {...props}
        hideToggle={
          <Button
            variant="ghost"
            size="icon-lg"
            className="text-muted-foreground [&_svg]:size-5!"
            aria-label={label}
            aria-pressed={hidden}
            title={label}
            onClick={() => setHidden(!hidden)}
          >
            <Icon />
          </Button>
        }
      />
    </HideValuesProvider>
  )
}

/** Where the dashboard lives. */
const DASHBOARD_PATH = '/painel'

function Dashboard({
  data: opened,
  bills,
  versions,
  today,
  connectedBanks = [],
  bankHealth = {},
  assets = NO_ASSETS,
  filtersOwner,
  hideToggle,
}: DashboardProps & { hideToggle: React.ReactNode }) {
  const month = today.slice(0, 7)
  const { data: ledger, failed, retry, showMonth } = useMonthsHistory(opened, month)
  const search = useUrlQuery(DASHBOARD_PATH)
  const remember = useRememberedFilters('painel', filtersOwner, search)
  const query = useMemo(() => parseAccountsQuery(search, ledger), [search, ledger])
  const chips = activeFilters(query, ledger)
  // The menu answers at once; the cards follow at lower priority.
  const applied = useDeferredValue(query)
  const filter: AccountsQuery = {
    banks: applied.banks,
    accounts: applied.accounts,
  }
  const accountIds = useMemo(
    () => searchAccountIds(applied, ledger.accounts),
    [applied, ledger.accounts],
  )
  const data = useMemo(() => narrowToAccounts(ledger, accountIds), [ledger, accountIds])
  // Its own rows under the same accounts: overdue bills never depend on the months loaded.
  const billsData = useMemo(
    () =>
      bills === null
        ? null
        : narrowToAccounts({ ...opened, ...bills, history: undefined }, accountIds),
    [bills, opened, accountIds],
  )
  const filtered = accountIds !== null
  const show = (next: SearchQuery) => {
    const params = searchParamsOf(next)
    remember(params)
    setUrlQuery(params === '' ? DASHBOARD_PATH : `${DASHBOARD_PATH}?${params}`, 'replace')
  }
  const results = useMemo(() => projectWindow(data, month, addMonths(month, 11)), [data, month])
  // The window starts at the current month, so it is always projected.
  const snapshot = balanceSnapshot(results, today) ?? {
    todayCents: 0,
    monthEndCents: 0,
  }
  const thisMonth = monthTotalsOf(results, month)
  // Everything one has, whatever accounts the other cards are filtered to.
  const worth = useMemo(() => {
    const [current] = projectWindow(ledger, month, month)
    const balances =
      current === undefined ? {} : accountBalancesOn(current, Number(today.slice(8, 10)))
    return netWorth(balances, ledger.accounts, assets)
  }, [ledger, month, today, assets])
  const budget = useBudgetMonth(data, versions, month)
  const budgetGroups = visibleBudgetGroups(data.budgetGroups, [budget])
  const lights = lightSummary(budgetGroups, budget)
  const monthEndDelta = snapshot.monthEndCents - snapshot.todayCents
  const banks = withConnectedBanks(
    bankBalancesOn(results, today, data.accounts, data.banks),
    // Not linked to any account: outside every filter.
    filtered ? [] : connectedBanks,
  )

  const { money, amount } = useMoneyFormat()

  const header = (
    <PageHeader
      title="Painel"
      actions={
        ledger.accounts.length > 0 ? (
          <SearchFiltersMenu
            data={ledger}
            query={query}
            chips={chips}
            screen="dashboard"
            onChange={(patch) => show({ ...query, ...patch })}
            onClear={() => show(EMPTY_SEARCH_QUERY)}
          />
        ) : undefined
      }
    />
  )

  if (data.accounts.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          title="Cadastre seu primeiro banco e conta"
          description="Em Conexões e contas, conecte um banco para trazer tudo sozinho ou crie uma conta manual."
          action={{ label: 'Começar', href: '#configuracoes/conexoes' }}
        />
      </>
    )
  }

  return (
    <>
      {header}
      <Warnings results={results} data={data} cards={assets.cards} today={today} />

      <section aria-label="Resumo" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Saldo hoje"
          cents={snapshot.todayCents}
          action={hideToggle}
          info="A soma do saldo de hoje das suas contas, incluindo o que você deve nos cartões. Nas contas conectadas é o saldo do banco; nas manuais, o que você lançou. Investimentos ficam em Patrimônio."
          hint={banks.length > 0 && <BankAvatars banks={banks} health={bankHealth} today={today} />}
        />
        <Stat
          label={`Fim de ${monthLabel(month)}`}
          cents={snapshot.monthEndCents}
          info="O saldo de hoje mais tudo que ainda está previsto entrar e sair até o último dia do mês."
          trend={deltaTrend(monthEndDelta, `${money(monthEndDelta)} até o fim do mês`)}
        />
        <Stat
          label="Resultado do mês"
          cents={thisMonth.netCents}
          info="Tudo que entra menos tudo que sai no mês inteiro: o que já aconteceu e o que está previsto. Transferências entre as suas contas não contam."
          hint={
            <>
              <span className="whitespace-nowrap">Entradas {money(thisMonth.inflowCents)}</span> ·{' '}
              <span className="whitespace-nowrap">
                Saídas <Money cents={0 - thisMonth.expenseCents} tone />
              </span>
            </>
          }
        />
        <Stat
          label="Patrimônio"
          cents={worth.totalCents}
          info="Contas e investimentos menos as dívidas (cartões e empréstimos), hoje. Vem dos bancos conectados e das suas contas manuais. É sempre de todas as contas, mesmo com filtro."
          hint={
            <Link href="/patrimonio" className="underline-offset-4 hover:underline">
              {filtered && <span className="whitespace-nowrap">Todas as contas · </span>}
              <span className="whitespace-nowrap">
                Investimentos {money(worth.investedCents)}
              </span>{' '}
              ·{' '}
              <span className="whitespace-nowrap">
                Dívidas <Money cents={0 - worth.debtCents} tone />
              </span>
            </Link>
          }
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Card className="min-w-0">
          <CardHeader>
            <Heading info="Quanto da renda do mês vai para cada grupo: o que já saiu e o que está previsto, dividido pela renda e comparado com a sua meta. Renda é só o que está na categoria Renda.">
              Orçamento
            </Heading>
            <CardDescription>
              {budgetSummary(budget, lights, capitalize(monthLongLabel(month)))}
            </CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/orcamento">
                  Orçamento <ArrowRight />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="min-w-0">
            {failed && <HistoryStatus failed onRetry={retry} />}
            <TrafficLight
              data={data}
              versions={versions}
              today={month}
              span={BUDGET_WINDOW.span}
              before={BUDGET_WINDOW.before}
              filter={filter}
              onShow={showMonth}
            />
          </CardContent>
        </Card>

        <UpcomingBills data={billsData} today={today} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="h-[22rem] min-w-0 lg:col-span-2">
          <CardHeader>
            <Heading info="O saldo de hoje mais tudo que está previsto até o fim de cada um dos próximos 12 meses: o que se repete, parcelas e faturas.">
              Saldo projetado
            </Heading>
            <CardDescription>
              Saldo {filtered ? 'das contas filtradas' : 'de todas as contas'} no fim de cada mês.
            </CardDescription>
            <CardAction>
              <Button variant="ghost" size="sm" asChild>
                <Link href={filtered ? `/transacoes?${searchParamsOf(applied)}` : '/transacoes'}>
                  Transações <ArrowRight />
                </Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col">
            <BalanceChart balances={monthEndBalances(results)} today={month} />
          </CardContent>
        </Card>

        <Card className="min-h-[22rem] min-w-0">
          <CardHeader>
            <Heading info="Em reais, o que já saiu e o que está previsto em cada grupo no mês, ao lado da meta: o percentual que você definiu no Orçamento vezes a renda do mês.">
              Grupos em {monthLabel(month)}
            </Heading>
            <CardDescription>
              Planejado ÷ meta · renda{' '}
              <span title={money(budget.incomeCents)}>{amount(budget.incomeCents)}</span>
              {budget.unclassifiedCents > 0 && ' · '}
              <UnclassifiedLink month={budget} filter={filter} suffix=" a classificar" />
            </CardDescription>
          </CardHeader>
          <CardContent>
            <BudgetGroupsThisMonth budgetGroups={budgetGroups} month={budget} filter={filter} />
          </CardContent>
        </Card>
      </div>
    </>
  )
}
