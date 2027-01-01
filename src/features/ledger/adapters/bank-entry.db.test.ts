// The two switches of a bank transaction against the LOCAL stack: the series
// it starts, joins or ends, with one "Desfazer".
import { rows } from '@/db'
import { adminDb, signUp } from '@/db/test-clients'
import type { EntryFields } from '@/features/ledger/core/schemas'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { entryRows, ledgerUser, overrideRows, type LedgerUser } from './ledger.db-fixtures'
import { listSeries } from './ledger.repo'
import { deleteEntry, updateEntry } from './ledger.write'
import { undoLastAction } from './undo.write'

const TODAY = '2026-12-28'

let user: LedgerUser
let feed: string

/** A transaction of the bank, as the sync leaves it in the ledger. */
async function bankEntry(startMonth: string, cents = -15000): Promise<string> {
  const db = adminDb()
  const own = { user_id: user.scope.userId, space_id: user.scope.spaceId }
  const [id, tx] = [randomUUID(), randomUUID()]
  await db
    .from('bank_transactions')
    .insert({
      ...own,
      id: tx,
      feed_account_id: feed,
      external_id: tx,
      date: `${startMonth}-18`,
      amount_cents: cents,
      description: 'Provedor Norte',
      status: 'POSTED',
      synced_at: '2026-12-28T12:00:00Z',
    })
    .throwOnError()
  await db
    .from('entries')
    .insert({
      ...own,
      id,
      kind: 'expense',
      description: 'Provedor Norte',
      amount_cents: cents,
      account_id: user.accountId,
      start_month: `${startMonth}-01`,
      day: 18,
      recurrence: 'none',
    })
    .throwOnError()
  await db
    .from('bank_entry_links')
    .insert({ ...own, bank_transaction_id: tx, entry_id: id })
    .throwOnError()
  return id
}

const fieldsOf = (month: string, patch: Partial<EntryFields> = {}): EntryFields => ({
  kind: 'expense',
  description: 'Provedor Norte',
  amountCents: -15000,
  accountId: user.accountId,
  toAccountId: null,
  categoryId: null,
  budgetGroup: null,
  tags: [],
  startMonth: month,
  day: 18,
  recurrence: 'none',
  repeatEvery: 1,
  monthBy: 'day',
  endMonth: null,
  subscription: false,
  ...patch,
})
const ON = { recurrence: 'monthly', subscription: true } as const

async function save(id: string, month: string, patch: Partial<EntryFields> = {}) {
  const result = await updateEntry(user.scope, id, fieldsOf(month, patch), { today: TODAY })
  if (!result.ok || result.undo === undefined) throw new Error('not saved')
  return result.undo
}
const seriesRows = async () =>
  (await entryRows(user.scope)).filter((e) => e.recurrence === 'monthly')
const linkOf = async (id: string) =>
  (await entryRows(user.scope)).find((e) => e.id === id)?.series_id ?? null

beforeEach(async () => {
  user = await ledgerUser('bank-entry')
  const db = adminDb()
  feed = randomUUID()
  const item = randomUUID()
  await db
    .from('bank_feed_items')
    .insert({ user_id: user.scope.userId, item_id: item })
    .throwOnError()
  rows(
    await db
      .from('bank_feed_accounts')
      .insert({
        id: feed,
        user_id: user.scope.userId,
        space_id: user.scope.spaceId,
        source: 'pluggy',
        item_id: item,
        external_id: feed,
        institution: 'Banco Exemplo',
        name: 'Conta',
        type: 'BANK',
        subtype: 'CHECKING_ACCOUNT',
        balance_cents: 0,
        account_id: user.accountId,
        mapping_source: 'manual',
        synced_at: '2026-12-28T12:00:00Z',
      })
      .select('id'),
  )
})

describe('the switches of a bank transaction', () => {
  it('starts the series on the transaction itself, renamed and all, and undoes it whole', async () => {
    const id = await bankEntry('2026-12')
    const undo = await save(id, '2026-12', { ...ON, description: 'Internet' })
    const [series] = await seriesRows()
    expect(series).toMatchObject({
      description: 'Internet',
      start_month: '2026-12-01',
      end_month: null,
      day: 18,
      subscription: true,
      repeat_source: 'marked',
    })
    expect(await linkOf(id)).toBe(series?.id)
    expect(await overrideRows(series?.id ?? '')).toMatchObject([
      { month: '2026-12-01', deleted: true },
    ])
    expect(await listSeries(user.scope)).toEqual({
      [series?.id ?? '']: {
        subscription: true,
        recurrence: 'monthly',
        repeatEvery: 1,
        monthBy: 'day',
        startMonth: '2026-12',
        day: 18,
        endMonth: null,
      },
    })
    await undoLastAction(user.scope, undo)
    expect(await seriesRows()).toEqual([])
    expect(await linkOf(id)).toBeNull()
  })

  it('changes only the flag of the series it already has', async () => {
    const id = await bankEntry('2026-12')
    await save(id, '2026-12', { recurrence: 'monthly' })
    await save(id, '2026-12', ON)
    expect(await seriesRows()).toMatchObject([{ subscription: true }])
    // Saving again, or from a screen that knows no switch, changes nothing of it.
    await save(id, '2026-12', ON)
    await save(id, '2026-12', { subscription: undefined })
    expect(await seriesRows()).toMatchObject([{ subscription: true, end_month: null }])
  })

  it('joins the forecast that already stands, which then starts on it', async () => {
    const id = await bankEntry('2026-11')
    const own = { user_id: user.scope.userId, space_id: user.scope.spaceId }
    const planned = randomUUID()
    await adminDb()
      .from('entries')
      .insert({
        ...own,
        id: planned,
        kind: 'expense',
        description: 'Norte',
        amount_cents: -14000,
        account_id: user.accountId,
        start_month: '2027-01-01',
        day: 25,
        recurrence: 'monthly',
      })
      .throwOnError()
    await save(id, '2026-11', ON)
    expect(await seriesRows()).toMatchObject([
      { id: planned, start_month: '2026-11-01', amount_cents: -15000, subscription: true },
    ])
    expect((await overrideRows(planned)).map((o) => o.month)).toEqual(['2026-11-01', '2026-12-01'])

    // Another bill of the company in the same month is one more, not the same.
    const other = await bankEntry('2026-11')
    await save(other, '2026-11', ON)
    expect(await seriesRows()).toHaveLength(2)
  })

  it('ends one the bank charged for months, and goes on with it when said again', async () => {
    const [first, second] = [await bankEntry('2026-11'), await bankEntry('2026-12')]
    await save(first, '2026-11', ON)
    const [series] = await seriesRows()
    await adminDb()
      .from('entries')
      .update({ series_id: series?.id ?? null })
      .eq('id', second)
      .throwOnError()
    await save(second, '2026-12')
    expect(await seriesRows()).toMatchObject([{ id: series?.id, end_month: '2026-12-01' }])
    // One that is over is off already: saving the entry again changes nothing of it.
    await save(second, '2026-12', { description: 'Internet' })
    expect(await seriesRows()).toMatchObject([
      { id: series?.id, end_month: '2026-12-01', subscription: true },
    ])
    // On again, the same one goes on.
    await save(second, '2026-12', ON)
    expect(await seriesRows()).toMatchObject([{ id: series?.id, end_month: null }])
  })

  it('removes one that never went on, and changes how it repeats', async () => {
    const id = await bankEntry('2026-12')
    await save(id, '2026-12', ON)
    await save(id, '2026-12')
    expect(await seriesRows()).toEqual([])

    await save(id, '2026-12', { recurrence: 'yearly' })
    const yearly = async () => (await entryRows(user.scope)).find((e) => e.recurrence !== 'none')
    expect(await yearly()).toMatchObject({ recurrence: 'yearly', start_month: '2026-12-01' })
    await save(id, '2026-12', { recurrence: 'monthly', endMonth: '2027-06' })
    expect(await yearly()).toMatchObject({ recurrence: 'monthly', end_month: '2027-06-01' })
  })

  it('leaves nothing behind when every forecast of it is deleted', async () => {
    const id = await bankEntry('2026-12')
    await save(id, '2026-12', ON)
    const [series] = await seriesRows()
    const from = { month: '2027-01', scope: 'future' } as const
    expect(await deleteEntry(user.scope, series?.id ?? '', from)).toMatchObject({ ok: true })
    expect(await seriesRows()).toEqual([])
  })

  it('refuses what is the bank’s, and another user', async () => {
    const id = await bankEntry('2026-12')
    const fields = fieldsOf('2026-12', { ...ON, amountCents: -1 })
    expect(await updateEntry(user.scope, id, fields, { today: TODAY })).toEqual({
      ok: false,
      reason: 'bank_locked',
    })
    const stranger = await signUp('bank-entry-other')
    expect(
      await updateEntry(stranger.scope, id, fieldsOf('2026-12', ON), { today: TODAY }),
    ).toEqual({
      ok: false,
      reason: 'not_found',
    })
  })
})
