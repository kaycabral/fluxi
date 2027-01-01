import { expect, it } from 'vitest'
import { presentQuality, qualitySchema, type QualityCounts } from './quality'

const COUNTS: QualityCounts = {
  people: 2,
  choices_since: '2027-01-01T00:00:00Z',
  recurrences: { detected: 8, deleted: 1, edited: 2, ended: 0, marked_by_hand: 3 },
  forecasts: { due: 3, came: 2 },
  categories: { transactions: 40, without: 10, automatic: 20, automatic_changed: 1 },
  names: { transactions: 40, renamed: 9, automatic: 4, automatic_changed: 1, nameless: 2 },
  income: {
    money_in: 5,
    unclassified: 1,
    as_income: 3,
    own_transfer_as_income: 0,
    salary_outside_income: 1,
  },
  balances: { accounts: 3, different: 0 },
}

it('says each count as a share of what it is part of', () => {
  expect(presentQuality(COUNTS)).toMatchObject({
    people_measured: 2,
    recurrences: { detected: 8, deleted_percent: 12.5 },
    forecasts: { came_percent: 66.7 },
    categories: { without_percent: 25, automatic_changed_percent: 5 },
    names: { nameless_percent: 5, automatic_changed_percent: 25 },
    income: { unclassified_percent: 20 },
    balances: { different: 0 },
  })
})

it('does not call it perfect, nor bad, when there is nothing to measure', () => {
  const empty = { ...COUNTS, forecasts: { due: 0, came: 0 } }
  expect(presentQuality(empty).forecasts.came_percent).toBeNull()
})

it('takes counts only: an amount or a text would not pass for one', () => {
  expect(qualitySchema.safeParse({ ...COUNTS, people: 'Ana' }).success).toBe(false)
  expect(qualitySchema.safeParse({ ...COUNTS, people: 1.5 }).success).toBe(false)
})
