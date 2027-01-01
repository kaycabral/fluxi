import { INCOME_CATEGORY_GROUP } from './defaults'
import type { BudgetGroupKey, Category } from './types'

/** Main categories whose money in is neither earned nor a refund: a loan, a redemption, own money moving. */
const BALANCE_ONLY_GROUPS: ReadonlySet<string> = new Set([
  'Empréstimos',
  'Investimentos',
  'Transferências',
])

/**
 * What money coming in means, by its main category alone:
 * - `income`: under "Renda", the only money the budget is measured against;
 * - `refund`: under a spending category ("Reembolso" included), so it takes
 *   from what was spent there;
 * - `balance`: a loan received, a redemption, a transfer: only the balance moves;
 * - `unclassified`: no category yet; it moves the balance and is shown apart.
 */
export type Inflow =
  | { type: 'income' | 'balance' | 'unclassified' }
  | { type: 'refund'; budgetGroup: BudgetGroupKey | null }

export type InflowCategory = Pick<Category, 'id' | 'groupName' | 'defaultBudgetGroup'>

export function inflowReader(
  categories: readonly InflowCategory[],
): (categoryId: string | null) => Inflow {
  const byId = new Map(categories.map((c) => [c.id, c]))
  return (categoryId) => {
    const category = categoryId === null ? undefined : byId.get(categoryId)
    if (category === undefined) return { type: 'unclassified' }
    if (category.groupName === INCOME_CATEGORY_GROUP) return { type: 'income' }
    if (BALANCE_ONLY_GROUPS.has(category.groupName)) return { type: 'balance' }
    return { type: 'refund', budgetGroup: category.defaultBudgetGroup }
  }
}
