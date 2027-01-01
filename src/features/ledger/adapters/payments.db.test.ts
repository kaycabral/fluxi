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
  paymentRows,
  rejection,
  type LedgerUser,
} from './ledger.db-fixtures'
import { loadLedger } from './ledger.repo'
import { changeOccurrenceDay, createEntry, deleteEntry, updateEntry } from './ledger.write'
import { markOccurrencePaid, unmarkOccurrencePaid } from './payments.write'
import { projectLedger } from './projection'

const WINDOW = { from: '2026-12', to: '2027-04' }

const rent = (accountId: string, patch: Partial<EntryFields> = {}) =>
  expense(accountId, { tags: [], ...patch })

let ana: LedgerUser
let bia: LedgerUser
let entryId: string

const payments = () => paymentRows(ana.id, bia.id)

beforeEach(async () => {
  ana = await ledgerUser('ana')
  bia = await ledgerUser('bia')
  entryId = randomUUID()
  await createEntry(ana.scope, entryId, rent(ana.accountId))
})

describe('markOccurrencePaid / unmarkOccurrencePaid', () => {
  it('marks idempotently (a replay only moves the date) and unmarks', async () => {
    const key = { entryId, month: '2027-01' }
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
        paidOn: p.paid_on,
      })),
    ).toEqual([{ userId: ana.id, entryId, month: '2027-01-01', paidOn: '2027-01-11' }])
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
      paidOn: '2026-12-10',
    })
    const after = await projectLedger(ana.scope, WINDOW)
    expect(after.months.map((m) => m.closingBalances)).toEqual(
      before.months.map((m) => m.closingBalances),
    )
  })

  it('refuses another user’s entry and never touches their payments', async () => {
    const key = { entryId, month: '2026-12' }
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
      markOccurrencePaid(ana.scope, { entryId, month: '2026-11', paidOn }),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
    await deleteEntry(ana.scope, entryId, { month: '2027-01', scope: 'one' })
    await expect(
      markOccurrencePaid(ana.scope, { entryId, month: '2027-01', paidOn }),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
  })
})

describe('payments under scoped edits and deletes', () => {
  async function payMonths(months: string[]) {
    for (const month of months) {
      await markOccurrencePaid(ana.scope, { entryId, month, paidOn: `${month}-10` })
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

  it('editing the series keeps payments of months that still occur', async () => {
    await payMonths(['2026-12', '2027-02'])
    // Starting later drops December's occurrence (and its payment).
    await updateEntry(ana.scope, entryId, rent(ana.accountId, { startMonth: '2027-01' }), null)
    expect((await payments()).map((p) => p.month)).toEqual(['2027-02-01'])
    await changeOccurrenceDay(ana.scope, { entryId, month: '2027-02', day: 12, scope: 'one' })
    expect((await payments()).map((p) => p.month)).toEqual(['2027-02-01'])
  })

  it('cascades with the user, leaving the other user’s payments', async () => {
    await payMonths(['2026-12'])
    const biaEntry = randomUUID()
    await createEntry(bia.scope, biaEntry, rent(bia.accountId))
    await markOccurrencePaid(bia.scope, {
      entryId: biaEntry,
      month: '2026-12',
      paidOn: '2026-12-10',
    })
    const { error } = await adminDb().auth.admin.deleteUser(ana.id)
    if (error) throw error
    expect((await payments()).map((p) => p.user_id)).toEqual([bia.id])
  })
})
