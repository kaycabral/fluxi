'use client'

import { lowBalances, tightCards, type CardLimit } from '@/features/assets/core/assets'
import { shortAccountLabel } from '@/features/ledger/core/account-filter'
import { dueDateLabel, formatPercent } from '@/features/ledger/core/format'
import type { MonthResult } from '@/features/ledger/core/projection'
import { EMPTY_SEARCH_QUERY, searchParamsOf } from '@/features/ledger/core/search'
import type { LedgerData } from '@/features/ledger/core/view'
import { Banner } from '@cbrl/design'
import { TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useMemo } from 'react'
import { useMoneyFormat } from '../money'
import { calendarHref } from '../transactions-link'

type Projected = { results: readonly MonthResult[]; data: LedgerData; today: string }

const LINK_CLASS = 'font-medium underline-offset-4 hover:underline'

/**
 * What needs attention ahead: an account that runs out (the total may be fine,
 * the money is just in another one) and a card close to its limit. Nothing
 * when all is well.
 */
export function Warnings({
  results,
  data,
  cards,
  today,
}: Projected & { cards: readonly CardLimit[] }) {
  const { money } = useMoneyFormat()
  const low = useMemo(() => lowBalances(results, data.accounts, today), [results, data, today])
  const tight = tightCards(cards.filter((c) => data.accounts.some((a) => a.id === c.accountId)))
  if (low.length + tight.length === 0) return null
  const nameOf = (id: string) => shortAccountLabel(id, data.accounts, data.banks)
  return (
    <Banner tone="warning" icon={<TriangleAlert />} role="group" aria-label="Avisos">
      <ul className="grid gap-1">
        {low.map(({ accountId, date, missingCents }) => (
          <li key={accountId}>
            <Link
              className={LINK_CLASS}
              href={calendarHref(
                'day',
                date,
                searchParamsOf({ ...EMPTY_SEARCH_QUERY, accounts: [accountId] }),
              )}
            >
              {nameOf(accountId)}
            </Link>{' '}
            fica negativa {date === today ? 'hoje' : `em ${dueDateLabel(date, today)}`}: faltam{' '}
            {money(missingCents)} para o que está previsto até o fim do próximo mês.
          </li>
        ))}
        {tight.map(({ card, use }) => (
          <li key={card.accountId}>
            <Link className={LINK_CLASS} href="/patrimonio">
              {nameOf(card.accountId)}
            </Link>{' '}
            está com {formatPercent(use)} do limite usado: restam {money(card.availableCents)}.
          </li>
        ))}
      </ul>
    </Banner>
  )
}
