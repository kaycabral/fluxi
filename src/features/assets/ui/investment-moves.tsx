import type { InvestmentMove } from '@/features/assets/core/assets'
import { dueDateLabel } from '@/features/ledger/core/format'
import { EMPTY_SEARCH_QUERY } from '@/features/ledger/core/search'
import { Money } from '@/features/ledger/ui/money'
import { TransactionsLink } from '@/features/ledger/ui/transactions-link'
import { ChevronRight } from 'lucide-react'
import { useId } from 'react'

/**
 * What went into and came out of an investment. Each one opens "Transações" on
 * the day and the account it went through: the bank may have paid several in
 * one credit, under a name that says nothing.
 */
export function InvestmentMoves({
  moves,
  today,
  onOpen,
}: {
  moves: readonly InvestmentMove[]
  today: string
  onOpen: () => void
}) {
  const id = useId()
  if (moves.length === 0) return null
  return (
    <section aria-labelledby={id} className="grid gap-1">
      <h3 id={id} className="text-sm font-medium">
        Aplicações e resgates
      </h3>
      <ul className="divide-y text-sm">
        {moves.map((move) => (
          <li key={move.id}>
            <Move move={move} today={today} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Move({
  move,
  today,
  onOpen,
}: {
  move: InvestmentMove
  today: string
  onOpen: () => void
}) {
  const { transaction } = move
  if (transaction === null) {
    return (
      <div className="flex items-center gap-2 py-2">
        <MoveText move={move} today={today} />
        {/* Where the others have their arrow, so the values line up. */}
        <span aria-hidden className="size-4 shrink-0" />
      </div>
    )
  }
  const { date, accountId } = transaction
  return (
    <TransactionsLink
      query={{ ...EMPTY_SEARCH_QUERY, from: date, to: date, accounts: [accountId] }}
      onClick={onOpen}
      className="hover:bg-accent focus-visible:ring-ring -mx-2 flex items-center gap-2 rounded-md px-2 py-2 outline-none focus-visible:ring-2"
    >
      <MoveText move={move} today={today} />
      <ChevronRight aria-hidden className="text-muted-foreground size-4 shrink-0" />
    </TransactionsLink>
  )
}

function MoveText({ move, today }: { move: InvestmentMove; today: string }) {
  const { date, redeemed, grossCents, netCents, transaction } = move
  const tax = grossCents - netCents
  return (
    <span className="grid min-w-0 flex-1">
      <span className="flex justify-between gap-4">
        <span>
          {redeemed ? 'Resgate' : 'Aplicação'} em {dueDateLabel(date, today)}
        </span>
        <Money cents={netCents} className="font-medium" />
      </span>
      {redeemed && tax > 0 && (
        <span className="text-muted-foreground">
          Já sem <Money cents={tax} /> de imposto
        </span>
      )}
      {transaction !== null && transaction.amountCents !== netCents && (
        <span className="text-muted-foreground">
          Na conta, somado a outros do dia: <Money cents={transaction.amountCents} />
        </span>
      )}
    </span>
  )
}
