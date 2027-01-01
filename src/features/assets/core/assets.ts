import { addMonths, isoDate } from '@/features/ledger/core/month'
import { dailyBalance, type MonthResult } from '@/features/ledger/core/projection'
import type { Account } from '@/features/ledger/core/types'

/**
 * What one owns and owes, as the banks say it ("Patrimônio"): investments,
 * loans and the limit of the cards. Pure; the numbers come from the bank sync
 * (`private.refresh_bank_assets`), the balance of the accounts from the ledger.
 */

/** Money that went into an investment, or came out of it. */
export type InvestmentMove = {
  id: string
  date: string
  redeemed: boolean
  /** Before and after the tax, positive. */
  grossCents: number
  netCents: number
  /** The transaction of the account it is, alone or along with others of the day. */
  transaction: { date: string; accountId: string; amountCents: number } | null
}

export type Investment = {
  id: string
  name: string
  institution: string
  /** "100% do CDI", or null when the bank does not say. */
  ratePercent: number | null
  rateType: string | null
  /** 0 once all of it was redeemed. */
  balanceCents: number
  investedCents: number
  profitCents: number
  /** What was invested, each part weighed by its days. */
  averageCents: number
  firstOn: string | null
  /** The day the balance is of, or the day the last of it was redeemed. */
  lastOn: string | null
  dueOn: string | null
  liquidOn: string | null
  goalId: string | null
  /** Latest first. */
  moves: readonly InvestmentMove[]
}

export type Loan = {
  id: string
  name: string
  institution: string
  /** What was borrowed. */
  contractCents: number
  /** All that was paid so far; null = the bank does not list the payments. */
  paidCents: number | null
  /** What the bank says is owed today. */
  remainingCents: number
  installmentCents: number | null
  installmentsTotal: number | null
  installmentsPaid: number | null
  installmentsOverdue: number
  /** Total cost a year: 0.62 = 62%. */
  yearlyCost: number | null
  payroll: boolean
  endsOn: string | null
  settled: boolean
}

export type CardLimit = { accountId: string; limitCents: number; availableCents: number }

export type Assets = {
  investments: readonly Investment[]
  loans: readonly Loan[]
  cards: readonly CardLimit[]
}

export const NO_ASSETS: Assets = { investments: [], loans: [], cards: [] }

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** Under a month, a yield told by the year is noise. */
const MIN_YIELD_DAYS = 30

export type Yield = {
  /** Over what was invested: 0.032 = 3.2%. */
  total: number
  /** The same pace for a year; null = too short to tell. */
  yearly: number | null
}

/** What an investment yielded; null when the bank does not say what it cost. */
export function yieldOf(investment: Investment): Yield | null {
  const { investedCents, profitCents, averageCents, firstOn, lastOn } = investment
  if (investedCents <= 0) return null
  const total = profitCents / investedCents
  const days = firstOn === null || lastOn === null ? 0 : daysBetween(firstOn, lastOn)
  if (days < MIN_YIELD_DAYS || averageCents <= 0) return { total, yearly: null }
  return { total, yearly: Math.max(0, 1 + profitCents / averageCents) ** (365 / days) - 1 }
}

export const isActive = (investment: Investment): boolean => investment.balanceCents > 0

/** Best yearly yield first, so they compare at a glance; the ones with none come last. */
export function byYield(investments: readonly Investment[]): Investment[] {
  const rank = (i: Investment) => yieldOf(i)?.yearly ?? -Infinity
  return investments.toSorted((a, b) => {
    const [first, second] = [rank(a), rank(b)]
    if (first !== second) return second > first ? 1 : -1
    return a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id)
  })
}

/** Share of the installments already paid (0–1), or null. */
export function loanProgress({ installmentsPaid, installmentsTotal }: Loan): number | null {
  if (installmentsPaid === null || installmentsTotal === null || installmentsTotal <= 0) return null
  return Math.min(1, installmentsPaid / installmentsTotal)
}

/** Share of the limit in use (0–1); null = the card has none. */
export function limitUse({ limitCents, availableCents }: CardLimit): number | null {
  if (limitCents <= 0) return null
  return Math.min(1, Math.max(0, (limitCents - availableCents) / limitCents))
}

export type NetWorth = {
  accountsCents: number
  investedCents: number
  /** What is owed, positive: the balance of cards and loan accounts, and the loans. */
  debtCents: number
  totalCents: number
}

/** Accounts and investments, less what is owed. `balances`: per account, today. */
export function netWorth(
  balances: Readonly<Record<string, number>>,
  accounts: readonly Pick<Account, 'id' | 'type'>[],
  { investments, loans }: Assets,
): NetWorth {
  const types = new Map(accounts.map((a) => [a.id, a.type]))
  let accountsCents = 0
  let investedCents = investments.reduce((sum, i) => sum + i.balanceCents, 0)
  let debtCents = loans
    .filter((loan) => !loan.settled)
    .reduce((sum, loan) => sum + loan.remainingCents, 0)
  for (const [id, cents] of Object.entries(balances)) {
    const type = types.get(id)
    if (type === 'credit' || type === 'loan') debtCents -= cents
    else if (type === 'investment') investedCents += cents
    else accountsCents += cents
  }
  return {
    accountsCents,
    investedCents,
    debtCents,
    totalCents: accountsCents + investedCents - debtCents,
  }
}

/** Whether there is more to see in "Patrimônio" than the accounts themselves. */
export const hasAssets = ({ investments, loans }: Assets): boolean =>
  investments.some(isActive) || loans.some((loan) => !loan.settled)

/** What the investments linked to each goal are worth. */
export function investedByGoal(investments: readonly Investment[]): Record<string, number> {
  const found: Record<string, number> = {}
  for (const { goalId, balanceCents } of investments) {
    if (goalId === null || balanceCents <= 0) continue
    found[goalId] = (found[goalId] ?? 0) + balanceCents
  }
  return found
}

/** A date of an investment on the calendar: nothing lands, it is a reminder. */
export type AssetMark = { id: string; date: string; label: string }

/** When each investment is due and, from today on, when it can be redeemed. */
export function assetMarks({ investments }: Assets, today: string): AssetMark[] {
  return investments
    .filter(isActive)
    .flatMap(({ id, name, dueOn, liquidOn }) => [
      ...(dueOn === null ? [] : [{ id: `${id}-due`, date: dueOn, label: `Vence: ${name}` }]),
      ...(liquidOn === null || liquidOn <= today || liquidOn === dueOn
        ? []
        : [{ id: `${id}-liquid`, date: liquidOn, label: `Já pode resgatar: ${name}` }]),
    ])
}

export type LowBalance = {
  accountId: string
  /** The first day that ends below zero. */
  date: string
  /** What is missing at the end of that first day. */
  firstMissingCents: number
  /** The day that ends lowest until the end of next month, the first of them. */
  worstDate: string
  /** What is missing on that worst day. */
  missingCents: number
}

/** The balance of `accountId` at the end of each day of `result` where it moves. */
function dayEnds(result: MonthResult, accountId: string): { date: string; cents: number }[] {
  const ends = new Map<string, number>()
  for (const { landing, balanceAfterCents } of dailyBalance(result, [accountId]).rows)
    ends.set(isoDate(result.month, landing.day), balanceAfterCents)
  return [...ends].map(([date, cents]) => ({ date, cents }))
}

/**
 * The checking accounts that will go below zero by the end of next month, each
 * with its first day: the total can be fine while one account is short. One
 * already below zero yesterday is no news.
 */
export function lowBalances(
  results: readonly MonthResult[],
  accounts: readonly Pick<Account, 'id' | 'type' | 'archived'>[],
  today: string,
): LowBalance[] {
  const month = today.slice(0, 7)
  const ahead = results.filter((r) => r.month === month || r.month === addMonths(month, 1))
  const found = accounts
    .filter((a) => a.type === 'checking' && !a.archived)
    .flatMap(({ id }): LowBalance[] => {
      const ends = ahead.flatMap((result) => dayEnds(result, id))
      const yesterday =
        ends.findLast((d) => d.date < today)?.cents ?? ahead[0]?.openingBalances[id] ?? 0
      const below = ends.filter((d) => d.date >= today && d.cents < 0)
      const first = below[0]
      if (yesterday < 0 || first === undefined) return []
      const worst = below.reduce((a, b) => (b.cents < a.cents ? b : a))
      return [
        {
          accountId: id,
          date: first.date,
          firstMissingCents: -first.cents,
          worstDate: worst.date,
          missingCents: -worst.cents,
        },
      ]
    })
  return found.sort((a, b) => a.date.localeCompare(b.date) || b.missingCents - a.missingCents)
}

/** From this share of the limit on, the card is worth a warning. */
export const TIGHT_LIMIT = 0.8

/** The cards over 80% of their limit. */
export function tightCards(cards: readonly CardLimit[]): { card: CardLimit; use: number }[] {
  return cards.flatMap((card) => {
    const use = limitUse(card)
    return use !== null && use > TIGHT_LIMIT ? [{ card, use }] : []
  })
}
