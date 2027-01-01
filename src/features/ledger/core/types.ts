import type { Month } from './month.ts'

/**
 * Domain types of the ledger, mirroring `src/db/schema.ts` with months as
 * {@link Month} and money as integer cents. Basis points: 10000 = 100%.
 */

/** Stable id of a budget group (`budget_groups.key`): the 6 seeded budget groups keep their historic keys. */
export type BudgetGroupKey = string

export type AccountType = 'checking' | 'credit' | 'benefit' | 'investment' | 'loan'
export type EntryKind = 'income' | 'expense' | 'transfer'
export type Recurrence = 'none' | 'monthly' | 'yearly'
/**
 * Which day a monthly series lands on (Google Calendar's options): the same
 * day number, the same nth weekday ("4ª quinta-feira") or the last such
 * weekday of the month, all taken from the start date.
 */
export type MonthBy = 'day' | 'weekday' | 'last_weekday'

export type Bank = {
  id: string
  name: string
  sort: number
  archived: boolean
}

export type Account = {
  id: string
  bankId: string
  name: string
  type: AccountType
  openingBalanceCents: number
  archived: boolean
}

export type Category = {
  id: string
  groupName: string
  name: string
  defaultBudgetGroup: BudgetGroupKey | null
  archived: boolean
  /** Emoji of the main category (`groupName`), shared by the whole group; null = none. */
  emoji: string | null
}

/**
 * The colors a budget group can take, in the order they are given out; no two
 * groups of a space share one. Green (money in), blue (a transfer) and gray (no
 * group) already mean something in every list, so no group wears them. The
 * database holds the same list (`budget_groups_color_check`).
 */
export const GROUP_COLORS = [
  'violet',
  'orange',
  'pink',
  'yellow',
  'teal',
  'brown',
  'plum',
  'wine',
  'rose',
  'indigo',
] as const
export type BudgetGroupColor = (typeof GROUP_COLORS)[number]

/** `limit`: spend up to the target. `minimum`: put aside at least the target (investment). */
export type BudgetGroupGoal = 'limit' | 'minimum'

export type BudgetGroup = {
  key: BudgetGroupKey
  name: string
  color: BudgetGroupColor
  goal: BudgetGroupGoal
  sort: number
  archived: boolean
}

/** A budget version: budget group targets (bps of income) from `startsMonth` until the next version. */
export type BudgetVersion = {
  id: string
  startsMonth: Month
  /** Missing budget group = 0%. */
  targets: Record<BudgetGroupKey, number>
}

/** `bill`: not a series, the forecast of a card's bill the sync keeps. */
export type RepeatSource = 'marked' | 'detected' | 'bill'

export type Entry = {
  id: string
  kind: EntryKind
  description: string
  /**
   * Amount of each occurrence, signed from `accountId`'s point of view
   * (negative = money leaves it): an expense is normally negative (positive =
   * refund), an income positive (negative = reversal), a transfer always
   * negative.
   */
  amountCents: number
  accountId: string
  toAccountId: string | null
  categoryId: string | null
  budgetGroup: BudgetGroupKey | null
  tags: readonly string[]
  startMonth: Month
  day: number
  recurrence: Recurrence
  /** Every N months (monthly) or N years (yearly); 1 otherwise. */
  repeatEvery: number
  /** `day` unless a monthly series lands on a weekday. */
  monthBy: MonthBy
  endMonth: Month | null
  /**
   * Materialized from a bank transaction (`bank_entry_links`): the bank owns
   * its amount, date, account, kind, repetition and "Pago"; the user may only
   * change description, category, budget group and tags. Never set by the form.
   */
  fromBank: boolean
  /**
   * The merchant the bank identified (bank entries only), shown as extra
   * information next to the description, which is never replaced by it.
   */
  merchantName: string | null
  /**
   * The other side of a bank transfer (Pix, TED, boleto): who received an
   * outgoing one, who paid an incoming one. Extra information, like the merchant.
   */
  counterpartyName?: string | null
  /** The CPF/CNPJ of that other side, as the bank writes it. */
  counterpartyDocument?: string | null
  /** The instant the bank says it happened (UTC, ISO); null = it only knows the day. */
  occurredAt?: string | null
  /** Its place among the bank's transactions of the same day and account. */
  bankOrder?: number | null
  /**
   * A bank entry's original description, as the bank sent it: what the entry
   * goes back to when the user clears the name they gave it.
   */
  bankDescription?: string | null
  /**
   * How a recurring entry of the user came to be: marked on a bank transaction
   * ("Repete") or detected by the sync; null = typed in the form.
   */
  repeatSource?: RepeatSource | null
  /** A service one can cancel ("Assinatura"): what the user says, or the sync when it detects one. */
  subscription?: boolean | null
  /**
   * The recurring entry this bank transaction is an occurrence of. It may no
   * longer exist: then the user said it does not repeat.
   */
  seriesId?: string | null
}

export type EntryOverride = {
  entryId: string
  month: Month
  /** Signed like the entry's amount; null = the series amount. */
  amountCents: number | null
  day: number | null
  /** No occurrence this month (never counts). */
  skipped: boolean
  /** Deleted by the user ("Só este mês"): as skipped. Months an old import skipped have only `skipped`; neither shows. */
  deleted: boolean
}

export function isBudgetGroupColor(value: string): value is BudgetGroupColor {
  return GROUP_COLORS.some((color) => color === value)
}
