import type { BudgetMonth } from '@/features/ledger/core/budget'
import { monthLabel } from '@/features/ledger/core/format'
import { unclassifiedMonthQuery, type AccountsQuery } from '@/features/ledger/core/search'
import { useMoneyFormat } from './money'
import { TransactionsLink } from './transactions-link'

/**
 * The month's money in without a category, which the income leaves out, leading
 * to the transactions to categorize; nothing when there is none.
 */
export function UnclassifiedLink({
  month,
  filter,
  suffix = '',
}: {
  month: Pick<BudgetMonth, 'month' | 'unclassifiedCents'>
  /** The accounts on screen: the link opens Transações on the same ones. */
  filter?: AccountsQuery
  /** Said after the amount where no row header names it. */
  suffix?: string
}) {
  const { money, amount } = useMoneyFormat()
  if (month.unclassifiedCents <= 0) return null
  return (
    <TransactionsLink
      query={{ ...unclassifiedMonthQuery(month.month), ...filter }}
      aria-label={`Entradas a classificar em ${monthLabel(month.month)}: ${money(month.unclassifiedCents)}`}
      className="underline underline-offset-4"
    >
      {amount(month.unclassifiedCents)}
      {suffix}
    </TransactionsLink>
  )
}
