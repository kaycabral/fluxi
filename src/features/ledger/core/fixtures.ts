import type { InflowCategory } from './inflow'
import type { Entry, EntryOverride } from './types'

/** What an income entry points at to count as income. */
export const SALARY: InflowCategory = {
  id: 'cat-salary',
  groupName: 'Renda',
  defaultBudgetGroup: null,
}

/** Test builders for the ledger core (plain data, no I/O). */
export function makeEntry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'e1',
    kind: 'expense',
    description: 'Luz',
    amountCents: -26000,
    accountId: 'checking',
    toAccountId: null,
    categoryId: null,
    budgetGroup: 'essential',
    tags: [],
    startMonth: '2026-09',
    day: 15,
    recurrence: 'monthly',
    repeatEvery: 1,
    monthBy: 'day',
    endMonth: null,
    fromBank: false,
    merchantName: null,
    ...overrides,
  }
}

export function makeOverride(overrides: Partial<EntryOverride> = {}): EntryOverride {
  return {
    entryId: 'e1',
    month: '2026-09',
    amountCents: null,
    day: null,
    skipped: false,
    deleted: false,
    ...overrides,
  }
}
