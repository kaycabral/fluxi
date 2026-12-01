// "Desfazer" through the Data API, signed in as real users of the LOCAL stack
// (`pnpm test:integration`): `apply_entry_changes` records, `undo_last_action`
// restores every row exactly as it was.
import { rows } from '@/db'
import { adminDb } from '@/db/test-clients'
import type { EntryFields } from '@/features/ledger/core/schemas'
import type { Scope } from '@/features/spaces/core/space'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { expense as baseExpense, ledgerUser, partRows, type LedgerUser } from './ledger.db-fixtures'
import { changeOccurrenceDay, createEntry, deleteEntry, updateEntry } from './ledger.write'
import { markOccurrencePaid, unmarkOccurrencePaid } from './payments.write'
import { forgetUndo, undoLastAction } from './undo.write'
import type { WriteResult } from './write-base'

let ana: LedgerUser
let bia: LedgerUser

const expense = (patch: Partial<EntryFields> = {}) => baseExpense(ana.accountId, patch)

/** Every row of the space's ledger (dates and timestamps included), to compare before/after. */
async function ledgerOf(scope: Scope) {
  const admin = adminDb()
  const space = scope.spaceId
  const [entries, parts, overrides, payments] = await Promise.all([
    admin.from('entries').select('*').eq('space_id', space),
    admin.from('entry_parts').select('*').eq('space_id', space),
    admin.from('entry_overrides').select('*').eq('space_id', space),
    admin.from('occurrence_payments').select('*').eq('space_id', space),
  ])
  const byId = <T extends { id: string }>(found: T[]) =>
    found.sort((a, b) => a.id.localeCompare(b.id))
  return {
    entries: byId(rows(entries)),
    parts: byId(rows(parts)),
    overrides: rows(overrides).sort((a, b) =>
      `${a.entry_id}${a.month}`.localeCompare(`${b.entry_id}${b.month}`),
    ),
    payments: byId(rows(payments)),
  }
}

async function snapshots(...users: string[]) {
  return rows(await adminDb().from('undo_snapshots').select('*').in('user_id', users))
}

function tokenOf(result: WriteResult): string {
  if (!result.ok || result.undo === undefined) throw new Error('not undoable')
  return result.undo
}

/** A monthly rent split 40/60, paid in December, skipped in February. */
async function seedSeries(): Promise<string> {
  const id = randomUUID()
  await createEntry(
    ana.scope,
    id,
    expense({
      parts: [
        { label: 'Adiantamento', bps: 4000, day: 20, nextMonth: false },
        { label: 'Resto', bps: 6000, day: 5, nextMonth: true },
      ],
    }),
  )
  const [part] = await partRows(id)
  await markOccurrencePaid(ana.scope, {
    entryId: id,
    month: '2026-12',
    partId: part?.id ?? null,
    paidOn: '2026-12-20',
  })
  await deleteEntry(ana.scope, id, { month: '2027-02', scope: 'one' })
  return id
}

beforeEach(async () => {
  ana = await ledgerUser('ana', 0)
  bia = await ledgerUser('bia', 0)
})

describe('undo', () => {
  it('removes a created entry, and a replay of the create offers no undo', async () => {
    const id = randomUUID()
    const created = await createEntry(ana.scope, id, expense({ recurrence: 'none' }))
    expect(await createEntry(ana.scope, id, expense({ recurrence: 'none' }))).toEqual({ ok: true })
    expect(await undoLastAction(ana.scope, tokenOf(created))).toEqual({ ok: true })
    expect((await ledgerOf(ana.scope)).entries).toEqual([])
  })

  it('brings back a series edited from one month on, removing the split it created', async () => {
    const id = await seedSeries()
    const before = await ledgerOf(ana.scope)
    const edited = await updateEntry(
      ana.scope,
      id,
      expense({
        amountCents: -250000,
        startMonth: '2027-01',
        parts: [
          { label: 'Adiantamento', bps: 4000, day: 20, nextMonth: false },
          { label: 'Resto', bps: 6000, day: 5, nextMonth: true },
        ],
      }),
      { month: '2027-01', scope: 'future' },
    )
    expect((await ledgerOf(ana.scope)).entries).toHaveLength(2)
    expect(await undoLastAction(ana.scope, tokenOf(edited))).toEqual({ ok: true })
    expect(await ledgerOf(ana.scope)).toEqual(before)
  })

  it('brings back a moved occurrence', async () => {
    const id = randomUUID()
    await createEntry(ana.scope, id, expense())
    const before = await ledgerOf(ana.scope)
    const moved = await changeOccurrenceDay(ana.scope, {
      entryId: id,
      month: '2027-01',
      day: 15,
      scope: 'one',
    })
    expect(await undoLastAction(ana.scope, tokenOf(moved))).toEqual({ ok: true })
    expect(await ledgerOf(ana.scope)).toEqual(before)
  })

  it('brings back a deleted series with its parts, overrides and payments', async () => {
    const id = await seedSeries()
    const before = await ledgerOf(ana.scope)
    const deleted = await deleteEntry(ana.scope, id, null)
    expect((await ledgerOf(ana.scope)).entries).toEqual([])
    expect(await undoLastAction(ana.scope, tokenOf(deleted))).toEqual({ ok: true })
    expect(await ledgerOf(ana.scope)).toEqual(before)
  })

  it('brings back one deleted occurrence and the end of a series', async () => {
    const id = await seedSeries()
    const before = await ledgerOf(ana.scope)
    const one = await deleteEntry(ana.scope, id, { month: '2027-01', scope: 'one' })
    expect(await undoLastAction(ana.scope, tokenOf(one))).toEqual({ ok: true })
    expect(await ledgerOf(ana.scope)).toEqual(before)
    const future = await deleteEntry(ana.scope, id, { month: '2027-03', scope: 'future' })
    expect(await undoLastAction(ana.scope, tokenOf(future))).toEqual({ ok: true })
    expect(await ledgerOf(ana.scope)).toEqual(before)
  })

  it('unmarks a payment and marks it again', async () => {
    const id = randomUUID()
    await createEntry(ana.scope, id, expense({ recurrence: 'none' }))
    const before = await ledgerOf(ana.scope)
    const key = { entryId: id, month: '2026-12', partId: null }
    const paid = await markOccurrencePaid(ana.scope, { ...key, paidOn: '2026-12-10' })
    expect(await undoLastAction(ana.scope, tokenOf(paid))).toEqual({ ok: true })
    expect(await ledgerOf(ana.scope)).toEqual(before)

    await markOccurrencePaid(ana.scope, { ...key, paidOn: '2026-12-10' })
    const paidState = await ledgerOf(ana.scope)
    const unpaid = await unmarkOccurrencePaid(ana.scope, key)
    expect(await undoLastAction(ana.scope, tokenOf(unpaid))).toEqual({ ok: true })
    expect(await ledgerOf(ana.scope)).toEqual(paidState)
    // Unmarking what is not paid changes nothing and offers no undo.
    expect(await unmarkOccurrencePaid(ana.scope, { ...key, month: '2027-01' })).toEqual({
      ok: true,
    })
  })

  it('only undoes the last action, once, for its own user, within the window', async () => {
    const first = await createEntry(ana.scope, randomUUID(), expense())
    const second = await createEntry(ana.scope, randomUUID(), expense())
    expect(await undoLastAction(ana.scope, tokenOf(first))).toEqual({
      ok: false,
      reason: 'undo_expired',
    })
    expect(await undoLastAction(bia.scope, tokenOf(second))).toEqual({
      ok: false,
      reason: 'undo_expired',
    })
    // Not even naming Ana's space.
    expect(
      await bia.db.rpc('undo_last_action', {
        p_space_id: ana.scope.spaceId,
        p_token: tokenOf(second),
      }),
    ).toMatchObject({ data: false, error: null })
    expect((await ledgerOf(ana.scope)).entries).toHaveLength(2)

    rows(
      await adminDb()
        .from('undo_snapshots')
        .update({ created_at: new Date(Date.now() - 3 * 60_000).toISOString() })
        .eq('user_id', ana.id)
        .select('token'),
    )
    expect(await undoLastAction(ana.scope, tokenOf(second))).toEqual({
      ok: false,
      reason: 'undo_expired',
    })

    // A new action sweeps the user's expired records.
    const third = await createEntry(ana.scope, randomUUID(), expense())
    expect(await snapshots(ana.id)).toHaveLength(1)
    expect(await undoLastAction(ana.scope, tokenOf(third))).toEqual({ ok: true })
    expect(await undoLastAction(ana.scope, tokenOf(third))).toEqual({
      ok: false,
      reason: 'undo_expired',
    })
  })

  it('forgets a record once its toast closed, but never a newer one', async () => {
    const first = await createEntry(ana.scope, randomUUID(), expense())
    const second = await createEntry(ana.scope, randomUUID(), expense())
    await forgetUndo(ana.scope, tokenOf(first))
    expect(await snapshots(ana.id)).toHaveLength(1)
    await forgetUndo(bia.scope, tokenOf(second))
    expect(await snapshots(ana.id)).toHaveLength(1)
    await forgetUndo(ana.scope, tokenOf(second))
    expect(await snapshots(ana.id)).toEqual([])
  })
})
