import { describe, expect, it } from 'vitest'
import { changesBankFields } from './bank-lock'
import { makeEntry } from './fixtures'
import type { EntryFields } from './schemas'

const entry = makeEntry({ recurrence: 'none', fromBank: true, startMonth: '2026-11', day: 3 })
const fields: EntryFields = {
  kind: entry.kind,
  description: entry.description,
  amountCents: entry.amountCents,
  accountId: entry.accountId,
  toAccountId: entry.toAccountId,
  categoryId: entry.categoryId,
  budgetGroup: entry.budgetGroup,
  tags: [...entry.tags],
  startMonth: entry.startMonth,
  day: entry.day,
  recurrence: entry.recurrence,
  repeatEvery: entry.repeatEvery,
  monthBy: entry.monthBy,
  endMonth: entry.endMonth,
}

describe('changesBankFields', () => {
  it('lets the user own description, category, budget group and tags', () => {
    expect(
      changesBankFields(entry, {
        ...fields,
        description: 'Outra',
        categoryId: 'c1',
        budgetGroup: 'comfort',
        tags: ['x'],
      }),
    ).toBe(false)
  })

  it('takes any repetition: it is of the series it belongs to', () => {
    const rule = { recurrence: 'yearly', repeatEvery: 2, endMonth: '2030-01' } as const
    expect(changesBankFields(entry, { ...fields, ...rule })).toBe(false)
  })

  it('flags every field the bank owns', () => {
    const patches: Partial<EntryFields>[] = [
      { kind: 'income' },
      { amountCents: 1 },
      { accountId: 'other' },
      { toAccountId: 'other' },
      { startMonth: '2026-12' },
      { day: 4 },
    ]
    for (const patch of patches)
      expect(changesBankFields(entry, { ...fields, ...patch })).toBe(true)
  })
})
