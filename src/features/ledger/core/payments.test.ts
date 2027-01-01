import { describe, expect, it } from 'vitest'
import { makeEntry, makeOverride } from './fixtures'
import { landingsIn, type Landing } from './occurrence'
import {
  addDays,
  bankSettles,
  groupPayables,
  landedBy,
  landingDate,
  onConnected,
  payablesWindow,
  paymentStatus,
  settledPayments,
  splitPayments,
  stalePayments,
  type OccurrencePayment,
} from './payments'
import type { Entry } from './types'

const rent = makeEntry({ id: 'rent', description: 'Aluguel', day: 10, amountCents: -200000 })

function landing(entry = rent, month = '2026-11'): Landing {
  const [found] = landingsIn(entry, [], month)
  if (found === undefined) throw new Error('no landing')
  return found
}

function paid(patch: Partial<OccurrencePayment> = {}): OccurrencePayment {
  return { entryId: 'rent', month: '2026-11', paidOn: '2026-11-09', ...patch }
}

describe('addDays', () => {
  it('crosses months, years and leap days', () => {
    expect(addDays('2026-11-28', 6)).toBe('2026-12-04')
    expect(addDays('2026-12-30', 2)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('paymentStatus', () => {
  it('is paid with a payment, else overdue before today and upcoming from today', () => {
    const l = landing()
    expect(landingDate(l)).toBe('2026-11-10')
    expect(paymentStatus(l, [paid()], '2026-11-30')).toBe('paid')
    expect(paymentStatus(l, [], '2026-11-11')).toBe('overdue')
    expect(paymentStatus(l, [], '2026-11-10')).toBe('upcoming')
    expect(paymentStatus(l, [paid({ month: '2026-10' })], '2026-11-24')).toBe('overdue')
  })

  it('looks for the payment of its competence when it lands in a later month', () => {
    const waiting = { ...landing(), month: '2026-12', day: 1, dueOn: '2026-11-10' }
    expect(paymentStatus(waiting, [paid()], '2026-11-30')).toBe('paid')
    expect(paymentStatus(waiting, [paid({ month: '2026-12' })], '2026-11-30')).toBe('upcoming')
  })
})

describe('groupPayables', () => {
  const today = '2026-11-24'
  const bills = [
    makeEntry({ id: 'late', day: 3, amountCents: -1000 }),
    makeEntry({ id: 'today', day: 24, amountCents: -2000 }),
    makeEntry({ id: 'soon', kind: 'income', budgetGroup: null, day: 30, amountCents: 5000 }),
    makeEntry({
      id: 'move',
      kind: 'transfer',
      budgetGroup: null,
      toAccountId: 'savings',
      day: 28,
      amountCents: -700,
    }),
    makeEntry({ id: 'paid', day: 1, amountCents: -3000 }),
  ]
  const november = bills.flatMap((e) => landingsIn(e, [], '2026-11'))
  const december = bills.flatMap((e) => landingsIn(e, [], '2026-12'))
  const january = bills.flatMap((e) => landingsIn(e, [], '2027-01'))
  const payments = [paid({ entryId: 'paid', month: '2026-11', paidOn: '2026-11-01' })]

  it('groups unpaid occurrences by date with totals per kind', () => {
    const groups = groupPayables([...november, ...december, ...january], payments, today)
    expect(groups.map((g) => g.key)).toEqual(['overdue', 'next7', 'nextMonth'])
    const [overdue, next7, nextMonth] = groups
    expect(overdue?.items.map((i) => i.landing.entry.id)).toEqual(['late'])
    expect(overdue?.items[0]?.status).toBe('overdue')
    expect(overdue?.label).toBe('Atrasadas')
    // today..today+6 (24 to 30 Nov); November's "paid" is out, December's is not.
    expect(next7?.items.map((i) => i.date)).toEqual(['2026-11-24', '2026-11-28', '2026-11-30'])
    expect(next7).toMatchObject({ incomeCents: 5000, expenseCents: 2000, transferCents: 700 })
    expect(nextMonth?.items.map((i) => i.landing.entry.id)).toEqual([
      'paid',
      'late',
      'today',
      'move',
      'soon',
    ])
  })

  it('puts the rest of the month apart from the next 7 days', () => {
    const groups = groupPayables(november, [], '2026-11-02')
    expect(groups.map((g) => [g.key, g.items.map((i) => i.landing.entry.id)])).toEqual([
      ['overdue', ['paid']],
      ['next7', ['late']],
      ['restOfMonth', ['today', 'move', 'soon']],
    ])
  })

  it('optionally lists the paid occurrences of the current month', () => {
    const groups = groupPayables(november, payments, today, { includePaid: true })
    const last = groups.at(-1)
    expect(last?.key).toBe('paid')
    expect(last?.items).toEqual([
      expect.objectContaining({ status: 'paid', payment: payments[0], date: '2026-11-01' }),
    ])
    expect(groupPayables(november, payments, today).some((g) => g.key === 'paid')).toBe(false)
  })

  it('ignores occurrences beyond next month', () => {
    expect(groupPayables(january, [], today)).toEqual([])
  })
})

describe('payablesWindow', () => {
  it('looks a fixed 12 months back and ends next month', () => {
    expect(payablesWindow('2026-11')).toEqual({ from: '2025-11', to: '2026-12' })
  })
})

describe('stalePayments', () => {
  it('flags months without an occurrence, skipped months, never those of another entry', () => {
    const entry = makeEntry({ id: 'rent', startMonth: '2026-10', endMonth: '2026-12' })
    const payments = [
      paid({ month: '2026-09' }),
      paid({ month: '2026-10' }),
      paid({ month: '2026-11' }),
      paid({ month: '2027-01' }),
      paid({ entryId: 'other', month: '2026-05' }),
    ]
    const overrides = [makeOverride({ entryId: 'rent', month: '2026-11', skipped: true })]
    expect(stalePayments(entry, overrides, payments).map((p) => p.month)).toEqual([
      '2026-09',
      '2026-11',
      '2027-01',
    ])
  })
})

describe('splitPayments', () => {
  it('moves payments from the split month to the new entry', () => {
    const payments = [
      paid({ month: '2026-10' }),
      paid({ month: '2026-11' }),
      paid({ month: '2026-12' }),
      paid({ entryId: 'other', month: '2026-12' }),
    ]
    expect(
      splitPayments(payments, { fromEntryId: 'rent', toEntryId: 'new', month: '2026-11' }),
    ).toEqual([
      paid({ month: '2026-10' }),
      paid({ entryId: 'new', month: '2026-11' }),
      paid({ entryId: 'new', month: '2026-12' }),
      paid({ entryId: 'other', month: '2026-12' }),
    ])
  })
})

describe('bankSettles', () => {
  const at = (entry: Entry, month: string) => {
    const [landing] = landingsIn(entry, [], month)
    if (landing === undefined) throw new Error('no landing')
    return landing
  }
  const connected = ['checking']

  it('answers for its own and for what is ahead on a connected account', () => {
    expect(bankSettles(at({ ...rent, fromBank: true }, '2026-12'), [], '2026-12-15')).toBe(true)
    expect(bankSettles(at(rent, '2027-01'), connected, '2026-12-15')).toBe(true)
    expect(bankSettles(at(rent, '2026-12'), connected, '2026-12-10')).toBe(true)
  })

  it('leaves to the user what is past, or on an account it does not see', () => {
    expect(bankSettles(at(rent, '2026-12'), connected, '2026-12-15')).toBe(false)
    expect(bankSettles(at(rent, '2027-01'), ['card'], '2026-12-15')).toBe(false)
    expect(onConnected({ accountId: 'checking', toAccountId: 'savings' }, connected)).toBe(false)
  })
})

describe('landedBy', () => {
  it('is every occurrence up to today, today included', () => {
    const series = { ...rent, startMonth: '2026-10' }
    const months = (today: string) => landedBy(series, today).map((l) => l.month)
    expect(months('2026-12-09')).toEqual(['2026-10', '2026-11'])
    expect(months('2026-12-10')).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(months('2026-10-09')).toEqual([])
  })
})

describe('settledPayments', () => {
  const rows = (
    entry: Entry,
    months: string[],
    overrides = [] as ReturnType<typeof makeOverride>[],
  ) => ({
    entries: [entry],
    overrides,
    payments: months.map((month) => paid({ month })),
  })
  const kept = (ledger: ReturnType<typeof rows>, connected: string[]) =>
    settledPayments(ledger, connected, '2026-11-20').map((p) => p.month)

  it('on a connected account, nothing still to come is paid', () => {
    const ledger = rows(rent, ['2026-10', '2026-11', '2026-12', '2027-05'])
    expect(kept(ledger, [rent.accountId])).toEqual(['2026-10', '2026-11'])
    // Kept by hand: paying ahead is the user's to say.
    expect(kept(ledger, [])).toEqual(['2026-10', '2026-11', '2026-12', '2027-05'])
  })

  it('goes by the day it lands on, with what was changed in that month', () => {
    const later = [makeOverride({ entryId: 'rent', month: '2026-11', day: 25 })]
    expect(kept(rows(rent, ['2026-11'], later), [rent.accountId])).toEqual([])
  })

  it("nor is what the bank lists ahead, like a card's next installments", () => {
    expect(kept(rows({ ...rent, fromBank: true }, ['2026-11', '2027-03']), [])).toEqual(['2026-11'])
  })

  it('leaves alone a payment whose entry is not loaded', () => {
    const ledger = { ...rows(rent, ['2027-01']), entries: [] }
    expect(kept(ledger, [rent.accountId])).toEqual(['2027-01'])
  })
})
