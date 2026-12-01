// "Pago/recebido" through the Data API, signed in as real users of the LOCAL
// stack (`pnpm test:integration`), and how scoped edits keep payments consistent.
import { adminDb } from '@/db/test-clients'
import type { EntryFields } from '@/features/ledger/core/schemas'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  entryRows,
  expense,
  ledgerUser,
  partRows,
  paymentRows,
  rejection,
  type LedgerUser,
} from './ledger.db-fixtures'
import { loadLedger } from './ledger.repo'
import { changeOccurrenceDay, createEntry, deleteEntry, updateEntry } from './ledger.write'
import { markOccurrencePaid, unmarkOccurrencePaid } from './payments.write'
import { projectLedger } from './projection'

const WINDOW = { from: '2026-12', to: '2027-04' }

const SPLIT: EntryFields['parts'] = [
  { label: 'Adiantamento', bps: 4000, day: 20, nextMonth: false },
  { label: 'Saldo', bps: 6000, day: 5, nextMonth: true },
]

const rent = (accountId: string, patch: Partial<EntryFields> = {}) =>
  expense(accountId, { tags: [], ...patch })

let ana: LedgerUser
let bia: LedgerUser
let entryId: string

const payments = () => paymentRows(ana.id, bia.id)
const partIds = async (id: string) => (await partRows(id)).map((p) => p.id)

beforeEach(async () => {
  ana = await ledgerUser('ana')
  bia = await ledgerUser('bia')
  entryId = randomUUID()
  await createEntry(ana.scope, entryId, rent(ana.accountId))
})

describe('markOccurrencePaid / unmarkOccurrencePaid', () => {
  it('marks idempotently (a replay only moves the date) and unmarks', async () => {
    const key = { entryId, month: '2027-01', partId: null }
    await expect(
      markOccurrencePaid(ana.scope, { ...key, paidOn: '2027-01-09' }),
    ).resolves.toMatchObject({ ok: true })
    await expect(
      markOccurrencePaid(ana.scope, { ...key, paidOn: '2027-01-11' }),
    ).resolves.toMatchObject({ ok: true })
    expect(
      (await payments()).map((p) => ({
        userId: p.user_id,
        entryId: p.entry_id,
        month: p.month,
        partId: p.part_id,
        paidOn: p.paid_on,
      })),
    ).toEqual([
      { userId: ana.id, entryId, month: '2027-01-01', partId: null, paidOn: '2027-01-11' },
    ])
    const ledger = await loadLedger(ana.scope, WINDOW)
    expect(ledger.payments).toEqual([{ ...key, paidOn: '2027-01-11' }])

    await expect(unmarkOccurrencePaid(ana.scope, key)).resolves.toMatchObject({ ok: true })
    await expect(unmarkOccurrencePaid(ana.scope, key)).resolves.toMatchObject({ ok: true })
    expect(await payments()).toEqual([])
  })

  it('does not change the projected balance', async () => {
    const before = await projectLedger(ana.scope, WINDOW)
    await markOccurrencePaid(ana.scope, {
      entryId,
      month: '2026-12',
      partId: null,
      paidOn: '2026-12-10',
    })
    const after = await projectLedger(ana.scope, WINDOW)
    expect(after.months.map((m) => m.closingBalances)).toEqual(
      before.months.map((m) => m.closingBalances),
    )
  })

  it('refuses another user’s entry and never touches their payments', async () => {
    const key = { entryId, month: '2026-12', partId: null }
    await expect(markOccurrencePaid(bia.scope, { ...key, paidOn: '2026-12-10' })).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    await markOccurrencePaid(ana.scope, { ...key, paidOn: '2026-12-10' })
    await unmarkOccurrencePaid(bia.scope, key)
    expect(await payments()).toHaveLength(1)
    expect((await loadLedger(bia.scope, WINDOW)).payments).toEqual([])
    // Not even straight through the Data API.
    const { data } = await bia.db
      .from('occurrence_payments')
      .delete()
      .eq('entry_id', entryId)
      .select('id')
    expect(data).toEqual([])
    expect(await payments()).toHaveLength(1)
  })

  it('the database refuses a payment pointing at another user’s entry', async () => {
    const error = await rejection(
      bia.db.from('occurrence_payments').insert({
        user_id: bia.id,
        space_id: bia.scope.spaceId,
        entry_id: entryId,
        month: '2026-12-01',
        paid_on: '2026-12-10',
      }),
    )
    expect(error.code).toBe('23503')
    expect(error.message).toContain('occurrence_payments_entry_fk')
  })

  it('refuses a month without an occurrence or a skipped one', async () => {
    const paidOn = '2026-12-10'
    await expect(
      markOccurrencePaid(ana.scope, { entryId, month: '2026-11', partId: null, paidOn }),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
    await deleteEntry(ana.scope, entryId, { month: '2027-01', scope: 'one' })
    await expect(
      markOccurrencePaid(ana.scope, { entryId, month: '2027-01', partId: null, paidOn }),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
  })

  it('pays each part of a split entry separately and refuses the whole/foreign parts', async () => {
    const salary = randomUUID()
    await createEntry(
      ana.scope,
      salary,
      rent(ana.accountId, { kind: 'income', budgetGroup: null, amountCents: 200000, parts: SPLIT }),
    )
    const [advance, rest] = await partIds(salary)
    if (advance === undefined || rest === undefined) throw new Error('parts missing')
    const paidOn = '2026-12-20'
    await expect(
      markOccurrencePaid(ana.scope, { entryId: salary, month: '2026-12', partId: null, paidOn }),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
    await expect(
      markOccurrencePaid(ana.scope, { entryId, month: '2026-12', partId: advance, paidOn }),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
    await markOccurrencePaid(ana.scope, {
      entryId: salary,
      month: '2026-12',
      partId: advance,
      paidOn,
    })
    await markOccurrencePaid(ana.scope, {
      entryId: salary,
      month: '2026-12',
      partId: rest,
      paidOn: '2027-01-05',
    })
    expect((await payments()).map((p) => p.part_id)).toEqual([advance, rest])
    // The database itself refuses a part of another entry.
    const error = await rejection(
      ana.db.from('occurrence_payments').insert({
        user_id: ana.id,
        space_id: ana.scope.spaceId,
        entry_id: entryId,
        month: '2026-12-01',
        part_id: advance,
        paid_on: paidOn,
      }),
    )
    expect(error.message).toContain('occurrence_payments_part_fk')
  })
})

describe('payments under scoped edits and deletes', () => {
  async function payMonths(months: string[]) {
    for (const month of months) {
      await markOccurrencePaid(ana.scope, { entryId, month, partId: null, paidOn: `${month}-10` })
    }
  }

  it('deleting one occurrence removes its payment only', async () => {
    await payMonths(['2026-12', '2027-01'])
    await deleteEntry(ana.scope, entryId, { month: '2027-01', scope: 'one' })
    expect((await payments()).map((p) => p.month)).toEqual(['2026-12-01'])
  })

  it('deleting "future" removes the payments from that month on', async () => {
    await payMonths(['2026-12', '2027-01', '2027-02'])
    await deleteEntry(ana.scope, entryId, { month: '2027-01', scope: 'future' })
    expect((await payments()).map((p) => p.month)).toEqual(['2026-12-01'])
  })

  it('deleting the series removes every payment', async () => {
    await payMonths(['2026-12', '2027-01'])
    await deleteEntry(ana.scope, entryId, { month: '2027-01', scope: 'all' })
    expect(await payments()).toEqual([])
  })

  it('a "future" split moves the payments from the split month to the new entry', async () => {
    await payMonths(['2026-12', '2027-01', '2027-02'])
    await updateEntry(
      ana.scope,
      entryId,
      rent(ana.accountId, { amountCents: -210000, startMonth: '2027-01' }),
      { month: '2027-01', scope: 'future' },
    )
    const split = (await entryRows(ana.scope)).find((r) => r.id !== entryId)?.id
    expect(split).toBeDefined()
    expect((await payments()).map((p) => [p.entry_id, p.month])).toEqual([
      [entryId, '2026-12-01'],
      [split, '2027-01-01'],
      [split, '2027-02-01'],
    ])
  })

  it('a "future" day change on a split entry moves part payments to the copied parts', async () => {
    const salary = randomUUID()
    const income = { kind: 'income' as const, budgetGroup: null, parts: SPLIT }
    await createEntry(ana.scope, salary, rent(ana.accountId, { ...income, amountCents: 200000 }))
    const [advance, rest] = await partIds(salary)
    if (advance === undefined || rest === undefined) throw new Error('parts missing')
    for (const month of ['2026-12', '2027-01']) {
      for (const partId of [advance, rest]) {
        await markOccurrencePaid(ana.scope, {
          entryId: salary,
          month,
          partId,
          paidOn: '2027-01-01',
        })
      }
    }
    await updateEntry(
      ana.scope,
      salary,
      rent(ana.accountId, { ...income, amountCents: 300000, startMonth: '2027-01' }),
      { month: '2027-01', scope: 'future' },
    )
    const split = (await entryRows(ana.scope)).find((r) => r.id !== salary && r.id !== entryId)?.id
    if (split === undefined) throw new Error('expected a split')
    const [newAdvance, newRest] = await partIds(split)
    // The original kept its part ids (edited in place), so December stays paid.
    expect(await partIds(salary)).toEqual([advance, rest])
    expect(
      (await payments())
        .filter((p) => p.entry_id !== entryId)
        .map((p) => [p.entry_id, p.month, p.part_id]),
    ).toEqual([
      [salary, '2026-12-01', advance],
      [salary, '2026-12-01', rest],
      [split, '2027-01-01', newAdvance],
      [split, '2027-01-01', newRest],
    ])
  })

  it('editing the series keeps payments of months that still occur', async () => {
    await payMonths(['2026-12', '2027-02'])
    // Starting later drops December's occurrence (and its payment).
    await updateEntry(ana.scope, entryId, rent(ana.accountId, { startMonth: '2027-01' }), null)
    expect((await payments()).map((p) => p.month)).toEqual(['2027-02-01'])
    await changeOccurrenceDay(ana.scope, { entryId, month: '2027-02', day: 12, scope: 'one' })
    expect((await payments()).map((p) => p.month)).toEqual(['2027-02-01'])
  })

  it('splitting an entry into parts drops its whole-occurrence payments', async () => {
    await payMonths(['2026-12'])
    await updateEntry(ana.scope, entryId, rent(ana.accountId, { parts: SPLIT }), null)
    expect(await payments()).toEqual([])
  })

  it('cascades with the user, leaving the other user’s payments', async () => {
    await payMonths(['2026-12'])
    const biaEntry = randomUUID()
    await createEntry(bia.scope, biaEntry, rent(bia.accountId))
    await markOccurrencePaid(bia.scope, {
      entryId: biaEntry,
      month: '2026-12',
      partId: null,
      paidOn: '2026-12-10',
    })
    const { error } = await adminDb().auth.admin.deleteUser(ana.id)
    if (error) throw error
    expect((await payments()).map((p) => p.user_id)).toEqual([bia.id])
  })
})
