import 'server-only'

import { rows } from '@/db'
import type { Assets, InvestmentMove } from '@/features/assets/core/assets'
import type { Scope } from '@/features/ledger/adapters/scope-filter'
import { viewerDb } from '@/lib/db'
import { readBackend, type BackendRead } from '@cbrl/next/server'

type MoveRow = {
  id: string
  on_date: string
  redeemed: boolean
  gross_cents: number
  net_cents: number
  bank_transactions: {
    date: string
    amount_cents: number
    bank_entry_links: { entries: { account_id: string } | null }[]
  } | null
}

function toMove(row: MoveRow): InvestmentMove {
  const found = row.bank_transactions
  // Null once the user deleted the entry: there is nothing to open.
  const entry = found?.bank_entry_links[0]?.entries ?? null
  return {
    id: row.id,
    date: row.on_date,
    redeemed: row.redeemed,
    grossCents: row.gross_cents,
    netCents: row.net_cents,
    transaction:
      found === null || entry === null
        ? null
        : {
            date: found.date,
            accountId: entry.account_id,
            amountCents: Math.abs(found.amount_cents),
          },
  }
}

/** The space's investments, loans and card limits, as the bank sync left them. */
export async function readAssets(scope: Scope): Promise<Assets> {
  const client = await viewerDb(scope.userId)
  const [investments, loans, cards] = await Promise.all([
    client
      .from('bank_investments')
      .select(
        `*, bank_investment_moves(id, on_date, redeemed, gross_cents, net_cents,
          bank_transactions(date, amount_cents, bank_entry_links(entries(account_id))))`,
      )
      .eq('space_id', scope.spaceId)
      .order('first_on')
      .order('on_date', { referencedTable: 'bank_investment_moves', ascending: false })
      .order('id', { referencedTable: 'bank_investment_moves' }),
    client.from('bank_loans').select('*').eq('space_id', scope.spaceId).order('ends_on'),
    client
      .from('bank_feed_accounts')
      .select('account_id, credit_limit_cents, available_limit_cents')
      .eq('space_id', scope.spaceId)
      .not('account_id', 'is', null)
      .not('credit_limit_cents', 'is', null)
      .order('created_at'),
  ])
  return {
    investments: rows(investments).map((r) => ({
      id: r.id,
      name: r.name,
      institution: r.institution,
      ratePercent: r.rate_percent,
      rateType: r.rate_type,
      balanceCents: r.balance_cents,
      investedCents: r.invested_cents,
      profitCents: r.profit_cents,
      averageCents: r.average_cents,
      firstOn: r.first_on,
      lastOn: r.last_on,
      dueOn: r.due_on,
      liquidOn: r.liquid_on,
      goalId: r.goal_id,
      moves: r.bank_investment_moves.map(toMove),
    })),
    loans: rows(loans).map((r) => ({
      id: r.id,
      name: r.name,
      institution: r.institution,
      contractCents: r.contract_cents,
      paidCents: r.paid_cents,
      remainingCents: r.remaining_cents,
      installmentCents: r.installment_cents,
      installmentsTotal: r.installments_total,
      installmentsPaid: r.installments_paid,
      installmentsOverdue: r.installments_overdue,
      yearlyCost: r.yearly_cost,
      payroll: r.payroll,
      endsOn: r.ends_on,
      settled: r.settled,
    })),
    cards: rows(cards).flatMap((r) =>
      r.account_id === null || r.credit_limit_cents === null
        ? []
        : [
            {
              accountId: r.account_id,
              limitCents: r.credit_limit_cents,
              availableCents: r.available_limit_cents ?? 0,
            },
          ],
    ),
  }
}

export function loadAssets(scope: Scope): Promise<BackendRead<Assets>> {
  return readBackend(() => readAssets(scope), { label: 'assets' })
}
