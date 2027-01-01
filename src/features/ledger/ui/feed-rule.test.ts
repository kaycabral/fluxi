import { accountsBefore } from '@/features/ledger/core/history'
import { createTimeline, projectWindow } from '@/features/ledger/core/view'
import { describe, expect, it } from 'vitest'
import { sampleData } from './test-fixtures'

describe('a bank-fed account with transactions added by hand', () => {
  const data = sampleData()
  const checking = data.accounts[0]?.id ?? ''
  const connected = sampleData({
    feed: { connectedAccountIds: [checking], today: '2026-12-31' },
  })

  it('lists the same transactions as any account', () => {
    const landings = (d: typeof data) =>
      projectWindow(d, '2026-09', '2027-01').map((m) => m.landings)
    expect(landings(connected)).toEqual(landings(data))
  })

  it('ends today at the balance the bank gives (the opening one, with no bank entry)', () => {
    const opening = data.accounts[0]?.openingBalanceCents
    const [december] = projectWindow(connected, '2026-12', '2026-12')
    expect(december?.closingBalances[checking]).toBe(opening)
    // Made up for once, however the months are walked.
    const timeline = createTimeline(connected)
    timeline.span('2026-10', '2026-11')
    expect(timeline.span('2026-12', '2026-12').at(-1)?.closingBalances[checking]).toBe(opening)
    const others = accountsBefore(connected).filter((a) => a.id !== checking)
    expect(others).toEqual(data.accounts.filter((a) => a.id !== checking))
  })
})
