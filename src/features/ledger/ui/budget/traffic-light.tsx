'use client'

import {
  budgetGroupCell,
  budgetMonths,
  hasIncome,
  versionFor,
  visibleBudgetGroups,
  type BudgetGroupCell,
  type BudgetMonth,
  type Light,
} from '@/features/ledger/core/budget'
import { formatPercent, monthLabel, monthTitle } from '@/features/ledger/core/format'
import { loadedFrom } from '@/features/ledger/core/history'
import { GROUP_DOT_CLASSES } from '@/features/ledger/core/labels'
import { addMonths, monthRange, type Month } from '@/features/ledger/core/month'
import {
  budgetGroupMonthQuery,
  monthQuery,
  type AccountsQuery,
} from '@/features/ledger/core/search'
import type { BudgetGroup, BudgetVersion } from '@/features/ledger/core/types'
import { projectWindow, type LedgerData } from '@/features/ledger/core/view'
import {
  Button,
  cn,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  useElementSize,
} from '@cbrl/design'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useMoneyFormat } from '../money'
import { TransactionsLink } from '../transactions-link'
import { UnclassifiedLink } from '../unclassified-link'

export const LIGHT_CLASSES: Record<Light, string> = {
  good: 'bg-success-muted text-success-muted-foreground',
  warn: 'bg-warning-muted text-warning-muted-foreground',
  bad: 'bg-destructive/15 text-destructive',
}

export const LIGHT_LABELS: Record<Light, string> = {
  good: 'dentro da meta',
  warn: 'perto da meta',
  bad: 'fora da meta',
}

const NO_VERSION_CLASS = 'bg-muted text-muted-foreground'

/**
 * The window both the dashboard widget and the budget page open on (and
 * "Hoje" brings back): `before` months before the current one (none: a small
 * card has no room for the past, one arrow away), then as many future months
 * as fit the card (`monthColumnsFor`, `monthsBeforeFor`). `span` is the
 * count the window opens on (its first month) before the card is measured.
 */
export const BUDGET_WINDOW = { span: 5, before: 0 } as const

/** Adaptive month columns: fixed group column, ~100px per month (fits "R$ 10.947,61"), 2 to 12 months. */
export const MONTH_COLUMNS = { groupWidth: 150, monthWidth: 100, min: 2, max: 12 } as const

/**
 * How many month columns fit `width` px of card: never fewer than `min`
 * (current and next: only below that does the table scroll horizontally) and
 * never more than `max` (a year ahead is the useful horizon; the arrows walk
 * further). `null` while the width is unknown.
 */
export function monthColumnsFor(width: number): number | null {
  if (!Number.isFinite(width) || width <= 0) return null
  const fit = Math.floor((width - MONTH_COLUMNS.groupWidth) / MONTH_COLUMNS.monthWidth)
  return Math.min(MONTH_COLUMNS.max, Math.max(MONTH_COLUMNS.min, fit))
}

/**
 * Fixed layout: the group column is `groupWidth` and the months share the
 * rest, so no value (or a value arriving) ever resizes a column; below
 * `groupWidth + min × monthWidth` the table scrolls.
 */
export const TABLE_CLASS = 'min-w-87.5 table-fixed text-sm'
export const GROUP_COLUMN_CLASS = 'bg-card sticky left-0 z-10 w-37.5'

/**
 * Before the card is measured (server render, first paint) the table carries
 * every column and a container query shows the ones `monthColumnsFor` would
 * keep, so the measurement that follows changes nothing on screen. Literal
 * classes (Tailwind), one per column: the first `min` always show; column `i`
 * needs `groupWidth + (i + 1) × monthWidth` px.
 */
export const COLUMN_FIT_CLASSES: readonly string[] = [
  '',
  '',
  'hidden @min-[450px]:table-cell',
  'hidden @min-[550px]:table-cell',
  'hidden @min-[650px]:table-cell',
  'hidden @min-[750px]:table-cell',
  'hidden @min-[850px]:table-cell',
  'hidden @min-[950px]:table-cell',
  'hidden @min-[1050px]:table-cell',
  'hidden @min-[1150px]:table-cell',
  'hidden @min-[1250px]:table-cell',
  'hidden @min-[1350px]:table-cell',
]

/**
 * Months before today the window opens on: on tight cards (up to
 * `TIGHT_COLUMNS`) the previous month would take too much of the table, so
 * they open on the current month and what comes next; roomier ones keep
 * `before` for context.
 */
/** Up to this many columns the window opens on the current month. */
export const TIGHT_COLUMNS = 3

export function monthsBeforeFor(columns: number, before: number): number {
  return columns <= TIGHT_COLUMNS ? 0 : before
}

/** First month shown by default: `before` months before today (default: the window ends two months after today). */
export function defaultFirstMonth(today: Month, span: number, before = span - 3): Month {
  return addMonths(today, -before)
}

/** Budget months (income, spending per budget group, version in force) over `[from, to]`. */
export function useBudgetMonths(
  data: LedgerData,
  versions: readonly BudgetVersion[],
  from: Month,
  to: Month,
): BudgetMonth[] {
  return useMemo(
    () => budgetMonths(projectWindow(data, from, to), versions),
    [data, versions, from, to],
  )
}

/** A month still being read: never shown as if nothing had been spent. */
function PendingCell() {
  return <Skeleton className="ml-auto h-4 w-10" />
}

/** Budget numbers of one month (no spending and no income when nothing lands there). */
export function useBudgetMonth(
  data: LedgerData,
  versions: readonly BudgetVersion[],
  month: Month,
): BudgetMonth {
  const [found] = useBudgetMonths(data, versions, month, month)
  return (
    found ?? {
      month,
      incomeCents: 0,
      unclassifiedCents: 0,
      byBudgetGroup: {},
      version: versionFor(month, versions),
    }
  )
}

function cellTitle(
  budgetGroup: BudgetGroup,
  month: BudgetMonth,
  cell: BudgetGroupCell,
  formatMoney: (cents: number) => string,
): string {
  if (month.version !== null && !hasIncome(month)) {
    return `${budgetGroup.name} em ${monthLabel(month.month)}: sem renda prevista, não dá para medir o grupo (${formatMoney(cell.plannedCents)} planejado).`
  }
  const planned = `${formatMoney(cell.plannedCents)} planejado (${formatPercent(cell.ratio)} da renda)`
  if (cell.targetBps === null || cell.light === null) {
    return `${budgetGroup.name} em ${monthLabel(month.month)}: ${planned}. Sem meta: mês antes da primeira versão do orçamento.`
  }
  const target = `meta ${budgetGroup.goal === 'minimum' ? 'mínima ' : ''}${formatPercent(cell.targetBps / 10000)} (${formatMoney(cell.targetCents ?? 0)})`
  return `${budgetGroup.name} em ${monthLabel(month.month)}: ${planned}, ${target}. ${LIGHT_LABELS[cell.light]}.`
}

/**
 * "Semáforo mensal": each budget group's planned share of the month's income against
 * the budget version in force that month (so changing the proportions never
 * repaints earlier months). Arrows walk the months; the current month is
 * highlighted. Each cell opens
 * "Transações" filtered by that budget group and month.
 */
export function TrafficLight({
  data,
  versions,
  today,
  span,
  before,
  filter,
  onShow,
  className,
}: {
  data: LedgerData
  versions: readonly BudgetVersion[]
  /** Current month. */
  today: Month
  /** How many months the window shows until the card is measured (then: as many as fit). */
  span: number
  /** Months before today in the default window (and on "Hoje") when the card has room. */
  before: number
  /** The accounts `data` was narrowed to: the links open Transações on the same ones. */
  filter?: AccountsQuery
  /** Told the first month on screen, so older months get loaded (`useMonthsHistory`). */
  onShow?: (first: Month) => void
  className?: string
}) {
  const { money, amount } = useMoneyFormat()
  const [measure, { width }] = useElementSize()
  const measured = monthColumnsFor(width)
  // Unmeasured: every column, fitted by CSS (`COLUMN_FIT_CLASSES`).
  const columns = measured ?? MONTH_COLUMNS.max
  const fit = (i: number) => (measured === null ? COLUMN_FIT_CLASSES[i] : undefined)
  // The default window depends on the measured width, so the arrows move an
  // offset from it (not a fixed first month): "Hoje" and resizes stay right.
  const opening = measured ?? span
  const initial = defaultFirstMonth(today, opening, monthsBeforeFor(opening, before))
  const [offset, setOffset] = useState(0)
  const first = addMonths(initial, offset)
  const last = addMonths(first, columns - 1)
  useEffect(() => onShow?.(first), [first, onShow])
  const months = useBudgetMonths(data, versions, first, last)
  const budgetGroups = visibleBudgetGroups(data.budgetGroups, months)
  const range = monthRange(first, last)

  return (
    <TooltipProvider>
      <div ref={measure} className={cn('@container grid gap-3', className)}>
        <div className="flex items-center justify-end gap-2">
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Mês anterior"
              onClick={() => setOffset((o) => o - 1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset(0)}
            >
              Hoje
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Próximo mês"
              onClick={() => setOffset((o) => o + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>

        <Table className={TABLE_CLASS}>
          <TableHeader>
            <TableRow>
              <TableHead className={GROUP_COLUMN_CLASS}>Grupo</TableHead>
              {range.map((m, i) => (
                <TableHead
                  key={m}
                  className={cn(
                    'px-1.5 text-right whitespace-nowrap',
                    fit(i),
                    m === today && 'bg-muted/60 text-foreground font-semibold',
                  )}
                  aria-current={m === today ? 'date' : undefined}
                >
                  <TransactionsLink
                    query={{ ...monthQuery(m), ...filter }}
                    className="hover:underline"
                    aria-label={`${monthTitle(m)}: ver as transações do mês`}
                  >
                    {monthTitle(m)}
                  </TransactionsLink>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow className="text-muted-foreground">
              <TableCell className="bg-card sticky left-0 z-10">Renda</TableCell>
              {months.map((m, i) => (
                <TableCell
                  key={m.month}
                  className={cn(
                    'px-1.5 text-right text-xs whitespace-nowrap tabular-nums',
                    fit(i),
                    m.month === today && 'bg-muted/60',
                  )}
                  title={loadedFrom(data, m.month) ? `Renda: ${money(m.incomeCents)}` : undefined}
                >
                  {loadedFrom(data, m.month) ? amount(m.incomeCents) : <PendingCell />}
                </TableCell>
              ))}
            </TableRow>
            {months.some((m) => m.unclassifiedCents > 0) && (
              <TableRow className="text-muted-foreground">
                <TableCell className="bg-card sticky left-0 z-10">A classificar</TableCell>
                {months.map((m, i) => (
                  <TableCell
                    key={m.month}
                    className={cn(
                      'px-1.5 text-right text-xs whitespace-nowrap tabular-nums',
                      fit(i),
                      m.month === today && 'bg-muted/60',
                    )}
                  >
                    {loadedFrom(data, m.month) && <UnclassifiedLink month={m} filter={filter} />}
                  </TableCell>
                ))}
              </TableRow>
            )}
            {budgetGroups.map((budgetGroup) => (
              <TableRow key={budgetGroup.key}>
                <TableCell className="bg-card sticky left-0 z-10 whitespace-nowrap">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        'size-2.5 shrink-0 rounded-xs',
                        GROUP_DOT_CLASSES[budgetGroup.color],
                      )}
                      aria-hidden
                    />
                    <span className="truncate">{budgetGroup.name}</span>
                    {budgetGroup.archived && (
                      <span className="text-muted-foreground text-xs">(arquivado)</span>
                    )}
                  </span>
                </TableCell>
                {months.map((m, i) => {
                  if (!loadedFrom(data, m.month)) {
                    return (
                      <TableCell key={m.month} className={cn('px-1 text-right', fit(i))}>
                        <PendingCell />
                      </TableCell>
                    )
                  }
                  const cell = budgetGroupCell(budgetGroup, m)
                  const label = cellTitle(budgetGroup, m, cell, money)
                  return (
                    <TableCell
                      key={m.month}
                      className={cn('px-1 text-right', fit(i), m.month === today && 'bg-muted/60')}
                    >
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <TransactionsLink
                            query={{
                              ...budgetGroupMonthQuery(budgetGroup.key, m.month),
                              ...filter,
                            }}
                            aria-label={`${label} Ver transações.`}
                            className={cn(
                              'focus-visible:ring-ring hover:ring-foreground/20 inline-block rounded-full px-2 py-0.5 text-xs tabular-nums outline-none hover:ring-1 focus-visible:ring-2',
                              cell.light === null ? NO_VERSION_CLASS : LIGHT_CLASSES[cell.light],
                            )}
                          >
                            {m.version !== null && !hasIncome(m) ? '–' : formatPercent(cell.ratio)}
                          </TransactionsLink>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-64">
                          {label} Clique para ver as transações.
                        </TooltipContent>
                      </Tooltip>
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </TooltipProvider>
  )
}
