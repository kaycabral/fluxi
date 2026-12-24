import { makeEntry, makeOverride } from '@/features/ledger/core/fixtures'
import {
  accountsBefore,
  calendarTarget,
  firstFoldedDay,
  loadedFrom,
  nextBlockFrom,
  withBlock,
} from '@/features/ledger/core/history'
import { projectWindow, type LedgerData } from '@/features/ledger/core/view'
import { describe, expect, it } from 'vitest'
import { blockOf, IDS, sampleData, windowOf } from './test-fixtures'

const plain = (id: string, startMonth: string, patch: Parameters<typeof makeEntry>[0] = {}) =>
  makeEntry({ id, startMonth, recurrence: 'none', accountId: IDS.cc, amountCents: -1000, ...patch })

/** The sample plus two years of one-offs. */
function whole(): LedgerData {
  const data = sampleData()
  return {
    ...data,
    entries: [
      plain('old', '2024-11'),
      plain('move', '2025-03', { kind: 'transfer', toAccountId: IDS.nucc, budgetGroup: null }),
      plain('gone', '2025-04', { accountId: IDS.old }),
      plain('recent', '2026-10', { day: 4 }),
      ...data.entries,
    ],
    payments: [{ entryId: 'recent', month: '2026-10', partId: null, paidOn: '2026-10-04' }],
  }
}

describe('the ledger in windows', () => {
  it('opens each account at what the folded entries leave it with', () => {
    const data = windowOf(whole(), '2026-11')
    expect(data.entries.map((e) => e.id)).not.toContain('old')
    expect(projectWindow(data, '2026-11', '2027-03')).toEqual(
      projectWindow(whole(), '2026-11', '2027-03'),
    )
    const all = whole()
    expect(accountsBefore(all)).toBe(all.accounts)
    // An account the balances do not know keeps its own opening.
    const unknown = { ...data, history: { ...data.history, balances: [] } }
    expect(accountsBefore(unknown)).toEqual(all.accounts)
  })

  it('keeps an entry with an override whole, however old', () => {
    const all = whole()
    const data = { ...all, overrides: [makeOverride({ entryId: 'old', month: '2024-11' })] }
    expect(windowOf(data, '2026-11').entries.map((e) => e.id)).toContain('old')
  })

  it('refuses a block that does not know an account', () => {
    const block = blockOf(whole(), '2025-03', '2026-11')
    const [first, ...rest] = block.history.balances
    if (first === undefined) throw new Error('no balances')
    const balances = [{ ...first, accountId: 'other' }, ...rest]
    expect(
      withBlock(windowOf(whole(), '2026-11'), {
        ...block,
        history: { ...block.history, balances },
      }),
    ).toBeNull()
  })

  it('knows which months are complete', () => {
    const data = windowOf(whole(), '2026-11')
    expect(loadedFrom(whole(), '1900-01')).toBe(true)
    expect(loadedFrom(data, '2026-11')).toBe(true)
    expect(loadedFrom(data, '2026-10')).toBe(false)
    // Nothing before the first entry, or at all, is missing.
    expect(loadedFrom(windowOf(whole(), '2024-11'), '1900-01')).toBe(true)
    expect(loadedFrom(windowOf(sampleData({ entries: [] }), '2026-11'), '1900-01')).toBe(true)
  })

  it('tells the first day of the folded past, per account and never of archived ones', () => {
    const data = windowOf(whole(), '2026-11')
    expect(firstFoldedDay(data, null)).toBe('2024-11-15')
    expect(firstFoldedDay(data, [IDS.nucc])).toBe('2025-03-15')
    expect(firstFoldedDay(data, [IDS.card])).toBeNull()
    expect(firstFoldedDay(data, [IDS.old])).toBeNull()
    expect(firstFoldedDay(whole(), null)).toBeNull()
  })

  it('puts an older block in front, to the same ledger', () => {
    const joined = withBlock(windowOf(whole(), '2026-11'), blockOf(whole(), '2025-03', '2026-11'))
    if (joined === null) throw new Error('the block does not fit')
    expect(joined.payments).toHaveLength(1)
    expect(projectWindow(joined, '2025-03', '2027-01')).toEqual(
      projectWindow(whole(), '2025-03', '2027-01'),
    )
  })

  it('refuses a block that does not add up', () => {
    const data = windowOf(whole(), '2026-11')
    const block = blockOf(whole(), '2026-08', '2026-11')
    expect(withBlock(whole(), block)).toBeNull()
    expect(withBlock(data, { ...block, before: '2026-10' })).toBeNull()
    expect(withBlock(data, { ...block, entries: [] })).toBeNull()
    expect(
      withBlock({ ...data, entries: [...data.entries, plain('recent', '2026-12')] }, block),
    ).toBeNull()
    const [, ...fewer] = block.history.balances
    expect(withBlock(data, { ...block, history: { ...block.history, balances: fewer } })).toBeNull()
    const [head, ...rest] = block.history.balances
    const swapped = [{ ...head, accountId: 'another', cents: 0, firstDay: null }, ...rest]
    expect(
      withBlock(data, { ...block, history: { ...block.history, balances: swapped } }),
    ).toBeNull()
  })

  it('drops from the check what a connected account plans in the past', () => {
    const feed = { connectedAccountIds: [IDS.cc], today: '2026-12-15' }
    const data = { ...windowOf(sampleData({ entries: [] }), '2026-11'), feed }
    const block = { ...blockOf(whole(), '2026-10', '2026-11'), history: data.history }
    // Planned: the bank already tells that past, so it moves nothing.
    expect(withBlock(data, block)?.entries.map((e) => e.id)).toEqual(['recent'])
  })

  it('walks back in blocks of 3 to 12 months, never past the first entry', () => {
    const data = windowOf(whole(), '2026-11')
    expect(nextBlockFrom(whole(), '1900-01')).toBeNull()
    expect(nextBlockFrom(data, '2026-11')).toBeNull()
    expect(nextBlockFrom(data, '2026-10')).toBe('2026-08')
    expect(nextBlockFrom(data, '2026-01')).toBe('2026-01')
    expect(nextBlockFrom(data, '1900-01')).toBe('2025-11')
    expect(nextBlockFrom(windowOf(whole(), '2025-02'), '1900-01')).toBe('2024-11')
  })

  it('keeps two steps behind the calendar, and the current year', () => {
    const today = '2026-12-15'
    expect(calendarTarget('month', today, today)).toBe('2026-01')
    expect(calendarTarget('month', '2026-02-01', today)).toBe('2025-11')
    expect(calendarTarget('week', '2026-01-01', today)).toBe('2025-10')
    expect(calendarTarget('year', today, today)).toBe('2025-01')
    expect(calendarTarget('schedule', today, today)).toBe('2025-12')
    expect(calendarTarget('month', '2027-05-01', today)).toBe('2026-01')
  })
})
