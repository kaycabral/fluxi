// Ledger writes through the Data API, signed in as real users of the LOCAL
// stack (`pnpm test:integration`): RLS, the composite foreign keys and the
// `apply_entry_changes` RPC prove the scoping and the atomic edits.
import { rows } from '@/db'
import { adminDb } from '@/db/test-clients'
import type { EntryFields } from '@/features/ledger/core/schemas'
import type { Scope } from '@/features/spaces/core/space'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  entryRows,
  expense,
  ledgerUser,
  overrideRows,
  partRows,
  rejection,
  type LedgerUser,
} from './ledger.db-fixtures'
import { listAccounts, listBanks } from './ledger.repo'
import {
  changeOccurrenceDay,
  createAccount,
  createBank,
  createEntry,
  deleteEntry,
  setAccountArchived,
  updateAccount,
  updateBank,
  updateEntry,
} from './ledger.write'
import { projectLedger } from './projection'

let ana: LedgerUser
let bia: LedgerUser

async function expenseByMonth(scope: Scope): Promise<Record<string, number>> {
  const { months } = await projectLedger(scope, { from: '2026-12', to: '2027-04' })
  return Object.fromEntries(months.map((m) => [m.month, m.totals.expenseCents]))
}

beforeEach(async () => {
  ana = await ledgerUser('ana')
  bia = await ledgerUser('bia')
})

describe('createEntry', () => {
  it('creates the entry with its parts, idempotently', async () => {
    const id = randomUUID()
    const fields = expense(ana.accountId, {
      kind: 'income',
      budgetGroup: null,
      description: 'Salário',
      amountCents: 200000,
      parts: [
        { label: 'Adiantamento', bps: 4000, day: 20, nextMonth: false },
        { label: 'Saldo', bps: 6000, day: 5, nextMonth: true },
      ],
    })
    await expect(createEntry(ana.scope, id, fields)).resolves.toMatchObject({ ok: true })
    await expect(createEntry(ana.scope, id, fields)).resolves.toEqual({ ok: true })
    expect(await entryRows(ana.scope)).toHaveLength(1)
    expect((await partRows(id)).map((p) => [p.label, p.bps, p.sort])).toEqual([
      ['Adiantamento', 4000, 0],
      ['Saldo', 6000, 1],
    ])
  })

  it('refuses another user’s account and does not leak a replayed id', async () => {
    await expect(createEntry(bia.scope, randomUUID(), expense(ana.accountId))).resolves.toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
    const id = randomUUID()
    await createEntry(ana.scope, id, expense(ana.accountId))
    await expect(createEntry(bia.scope, id, expense(bia.accountId))).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    expect(await entryRows(bia.scope)).toHaveLength(0)
  })

  it('refuses a scope whose space is another user’s', async () => {
    const forged = { userId: bia.id, spaceId: ana.scope.spaceId }
    await expect(createEntry(forged, randomUUID(), expense(ana.accountId))).resolves.toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
    expect(await entryRows(ana.scope)).toHaveLength(0)
  })
})

describe('updateEntry', () => {
  let id: string
  beforeEach(async () => {
    id = randomUUID()
    await createEntry(ana.scope, id, expense(ana.accountId))
  })

  it('replaces every field of a whole-entry edit', async () => {
    const result = await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, {
        description: 'Aluguel novo',
        amountCents: -210000,
        startMonth: '2027-01',
      }),
      null,
    )
    expect(result).toMatchObject({ ok: true })
    const [row] = await entryRows(ana.scope)
    expect(row).toMatchObject({
      description: 'Aluguel novo',
      amount_cents: -210000,
      start_month: '2027-01-01',
    })
  })

  it('refuses an edit computed from a version that changed meanwhile (stale)', async () => {
    const [read] = await entryRows(ana.scope)
    if (read === undefined) throw new Error('entry missing')
    // Another tab edits the entry between this edit's read and its write.
    await updateEntry(ana.scope, id, expense(ana.accountId, { description: 'Outra aba' }), null)
    const { data, error } = await ana.db.rpc('apply_entry_changes', {
      p_space_id: ana.scope.spaceId,
      p_changes: { expect: [{ id, updated_at: read.updated_at }], delete_entries: [id] },
    })
    expect(data).toBeNull()
    expect(error).toMatchObject({ code: 'P0001', message: 'stale' })
    expect(await entryRows(ana.scope)).toHaveLength(1)
  })

  it('needs a scope when an occurrence amount changes', async () => {
    await expect(
      updateEntry(
        ana.scope,
        id,
        expense(ana.accountId, { amountCents: -250000, startMonth: '2027-02' }),
        { month: '2027-02', scope: null },
      ),
    ).resolves.toEqual({ ok: false, reason: 'scope_required' })
  })

  describe('a new split on an occurrence', () => {
    const split: EntryFields['parts'] = [
      { label: 'Adiantamento', bps: 4000, day: 15, nextMonth: false },
      { label: 'Saldo', bps: 6000, day: 30, nextMonth: false },
    ]
    const withSplit = () => expense(ana.accountId, { startMonth: '2027-02', day: 15, parts: split })

    it('needs a scope, and a series scope', async () => {
      await expect(
        updateEntry(ana.scope, id, withSplit(), { month: '2027-02', scope: null }),
      ).resolves.toEqual({ ok: false, reason: 'scope_required' })
      await expect(
        updateEntry(ana.scope, id, withSplit(), { month: '2027-02', scope: 'one' }),
      ).resolves.toEqual({ ok: false, reason: 'split_needs_series' })
      expect(await partRows(id)).toEqual([])
    })

    it('"future" splits only the new series; earlier months stay whole', async () => {
      await expect(
        updateEntry(ana.scope, id, withSplit(), { month: '2027-02', scope: 'future' }),
      ).resolves.toMatchObject({ ok: true })
      const [before, after] = await entryRows(ana.scope)
      if (before === undefined || after === undefined) throw new Error('expected a split')
      expect([before.id, before.end_month, before.day]).toEqual([id, '2027-01-01', 10])
      expect([after.start_month, after.day]).toEqual(['2027-02-01', 15])
      expect(await partRows(id)).toEqual([])
      expect((await partRows(after.id)).map((p) => [p.label, p.bps, p.day])).toEqual([
        ['Adiantamento', 4000, 15],
        ['Saldo', 6000, 30],
      ])
    })

    it('"all" splits the whole series', async () => {
      await expect(
        updateEntry(ana.scope, id, withSplit(), { month: '2027-02', scope: 'all' }),
      ).resolves.toMatchObject({ ok: true })
      const found = await entryRows(ana.scope)
      expect(found.map((r) => [r.id, r.start_month, r.day])).toEqual([[id, '2026-12-01', 15]])
      expect(await partRows(id)).toHaveLength(2)
    })
  })

  it('applies series fields without a scope when amount and day are unchanged', async () => {
    await expect(
      updateEntry(
        ana.scope,
        id,
        expense(ana.accountId, { description: 'Moradia', tags: [], startMonth: '2027-02' }),
        { month: '2027-02', scope: null },
      ),
    ).resolves.toMatchObject({ ok: true })
    const [row] = await entryRows(ana.scope)
    expect(row).toMatchObject({ description: 'Moradia', tags: [], start_month: '2026-12-01' })
  })

  it('moves the start of the repetition when the date goes to another month', async () => {
    // The first occurrence (dez/26) moved to nov/26: the repetition starts a month earlier.
    await expect(
      updateEntry(ana.scope, id, expense(ana.accountId, { startMonth: '2026-11' }), {
        month: '2026-12',
        scope: null,
      }),
    ).resolves.toMatchObject({ ok: true })
    const [row] = await entryRows(ana.scope)
    expect(row).toMatchObject({ start_month: '2026-11-01', end_month: null, day: 10 })
    // A later occurrence moved forward shifts the start by as many months.
    await updateEntry(ana.scope, id, expense(ana.accountId, { startMonth: '2027-04' }), {
      month: '2027-02',
      scope: null,
    })
    expect((await entryRows(ana.scope))[0]?.start_month).toBe('2027-01-01')
  })

  it('refuses to move the repetition past its end', async () => {
    await expect(
      updateEntry(
        ana.scope,
        id,
        expense(ana.accountId, { startMonth: '2027-06', endMonth: '2027-02' }),
        { month: '2026-12', scope: null },
      ),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
    expect((await entryRows(ana.scope))[0]?.start_month).toBe('2026-12-01')
  })

  it('"one" writes an override for that month only', async () => {
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -250000, startMonth: '2027-02' }),
      { month: '2027-02', scope: 'one' },
    )
    expect(await expenseByMonth(ana.scope)).toMatchObject({
      '2027-01': 200000,
      '2027-02': 250000,
      '2027-03': 200000,
    })
  })

  it('re-signs the series and its overrides when the kind changes direction', async () => {
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -250000, startMonth: '2027-02' }),
      { month: '2027-02', scope: 'one' },
    )
    const income = { kind: 'income' as const, budgetGroup: null, startMonth: '2027-01' }
    await updateEntry(ana.scope, id, expense(ana.accountId, { ...income, amountCents: 200000 }), {
      month: '2027-01',
      scope: null,
    })
    const [row] = await entryRows(ana.scope)
    expect(row).toMatchObject({ kind: 'income', amount_cents: 200000 })
    expect((await overrideRows(id)).map((o) => o.amount_cents)).toEqual([250000])
    // A transfer always leaves its source: a positive amount turns negative.
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, {
        kind: 'transfer',
        budgetGroup: null,
        toAccountId: ana.otherAccountId,
        amountCents: -200000,
      }),
      null,
    )
    expect((await overrideRows(id)).map((o) => o.amount_cents)).toEqual([-250000])
  })

  it('"future" splits the series in one change', async () => {
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -250000, startMonth: '2027-02' }),
      { month: '2027-02', scope: 'one' },
    )
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -300000, day: 12, startMonth: '2027-03' }),
      { month: '2027-03', scope: 'future' },
    )
    const found = await entryRows(ana.scope)
    expect(found.map((r) => [r.start_month, r.end_month, r.amount_cents, r.day])).toEqual([
      ['2026-12-01', '2027-02-01', -200000, 10],
      ['2027-03-01', null, -300000, 12],
    ])
    expect(await overrideRows(id)).toHaveLength(1)
    expect(await expenseByMonth(ana.scope)).toEqual({
      '2026-12': 200000,
      '2027-01': 200000,
      '2027-02': 250000,
      '2027-03': 300000,
      '2027-04': 300000,
    })
  })

  it('"all" edits the series and clears the patched field from overrides', async () => {
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -250000, startMonth: '2027-02' }),
      { month: '2027-02', scope: 'one' },
    )
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -220000, startMonth: '2027-01' }),
      { month: '2027-01', scope: 'all' },
    )
    expect(await overrideRows(id)).toHaveLength(0)
    expect(Object.values(await expenseByMonth(ana.scope))).toEqual([
      220000, 220000, 220000, 220000, 220000,
    ])
  })

  it('writes nothing when the edit is refused', async () => {
    const result = await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -300000, endMonth: '2027-01', startMonth: '2027-03' }),
      { month: '2027-03', scope: 'future' },
    )
    expect(result).toEqual({ ok: false, reason: 'no_occurrence' })
    const [row] = await entryRows(ana.scope)
    expect(row).toMatchObject({ amount_cents: -200000, end_month: null })
  })

  it('is a no-op for another user', async () => {
    await expect(
      updateEntry(bia.scope, id, expense(bia.accountId, { description: 'Hack' }), null),
    ).resolves.toEqual({ ok: false, reason: 'not_found' })
    const [row] = await entryRows(ana.scope)
    expect(row?.description).toBe('Aluguel')
  })

  it('refuses moving the entry to another user’s account', async () => {
    await expect(updateEntry(ana.scope, id, expense(bia.accountId), null)).resolves.toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
  })
})

describe('repetition rule', () => {
  it('stores every N months on a weekday, and the database refuses a rule on the wrong recurrence', async () => {
    const id = randomUUID()
    await expect(
      createEntry(ana.scope, id, expense(ana.accountId, { repeatEvery: 2, monthBy: 'weekday' })),
    ).resolves.toMatchObject({ ok: true })
    const [row] = await entryRows(ana.scope)
    expect(row).toMatchObject({ repeat_every: 2, month_by: 'weekday' })
    const error = await rejection(
      ana.db.from('entries').update({ recurrence: 'none' }).eq('id', id),
    )
    expect(error.code).toBe('23514')
  })
})

describe('changeOccurrenceDay', () => {
  it('moves a one-off entry and scopes a recurring one', async () => {
    const once = randomUUID()
    const monthly = randomUUID()
    await createEntry(ana.scope, once, expense(ana.accountId, { recurrence: 'none' }))
    await createEntry(ana.scope, monthly, expense(ana.accountId))
    await expect(
      changeOccurrenceDay(ana.scope, { entryId: once, month: '2026-12', day: 3, scope: null }),
    ).resolves.toMatchObject({ ok: true })
    await expect(
      changeOccurrenceDay(ana.scope, { entryId: monthly, month: '2027-01', day: 3, scope: null }),
    ).resolves.toEqual({ ok: false, reason: 'scope_required' })
    await expect(
      changeOccurrenceDay(ana.scope, { entryId: monthly, month: '2027-01', day: 3, scope: 'one' }),
    ).resolves.toMatchObject({ ok: true })
    await expect(
      changeOccurrenceDay(ana.scope, { entryId: monthly, month: '2027-01', day: 3, scope: null }),
    ).resolves.toMatchObject({ ok: true })
    const [override] = await overrideRows(monthly)
    expect(override).toMatchObject({ month: '2027-01-01', day: 3 })
    await expect(
      changeOccurrenceDay(bia.scope, { entryId: monthly, month: '2027-01', day: 9, scope: 'all' }),
    ).resolves.toEqual({ ok: false, reason: 'not_found' })
    await expect(
      changeOccurrenceDay(ana.scope, { entryId: once, month: '2027-05', day: 9, scope: null }),
    ).resolves.toEqual({ ok: false, reason: 'no_occurrence' })
  })
})

describe('deleteEntry', () => {
  let id: string
  beforeEach(async () => {
    id = randomUUID()
    await createEntry(ana.scope, id, expense(ana.accountId))
  })

  it('"one" deletes that occurrence (skipped and never shown)', async () => {
    await deleteEntry(ana.scope, id, { month: '2027-01', scope: 'one' })
    await deleteEntry(ana.scope, id, { month: '2027-01', scope: 'one' })
    expect(await expenseByMonth(ana.scope)).toMatchObject({ '2027-01': 0, '2027-02': 200000 })
    expect(await overrideRows(id)).toEqual([
      expect.objectContaining({ month: '2027-01-01', skipped: true, deleted: true }),
    ])
  })

  it('refuses a deleted occurrence that is not skipped', async () => {
    const error = await rejection(
      ana.db.from('entry_overrides').insert({
        entry_id: id,
        user_id: ana.id,
        space_id: ana.scope.spaceId,
        month: '2027-01-01',
        skipped: false,
        deleted: true,
      }),
    )
    expect(error.message).toContain('entry_overrides_deleted_is_skipped')
  })

  it('"future" ends the series before the month', async () => {
    await updateEntry(
      ana.scope,
      id,
      expense(ana.accountId, { amountCents: -1, startMonth: '2027-03' }),
      { month: '2027-03', scope: 'one' },
    )
    await deleteEntry(ana.scope, id, { month: '2027-02', scope: 'future' })
    const [row] = await entryRows(ana.scope)
    expect(row?.end_month).toBe('2027-01-01')
    expect(await overrideRows(id)).toHaveLength(0)
  })

  it('"future" keeps the installments already due', async () => {
    const inst = randomUUID()
    await createEntry(
      ana.scope,
      inst,
      expense(ana.accountId, { recurrence: 'installments', installments: 12 }),
    )
    await deleteEntry(ana.scope, inst, { month: '2027-03', scope: 'future' })
    const row = (await entryRows(ana.scope)).find((r) => r.id === inst)
    expect(row?.installments).toBe(3)
    // 200000 in 12x: 16674 + 11 × 16666; the 3 kept keep their share of the total.
    expect(row?.amount_cents).toBe(-(200000 - 16666 * 9))
  })

  it('"future" from the first month and "all" delete the entry', async () => {
    await deleteEntry(ana.scope, id, { month: '2026-12', scope: 'future' })
    expect(await entryRows(ana.scope)).toHaveLength(0)
    const other = randomUUID()
    await createEntry(ana.scope, other, expense(ana.accountId))
    await deleteEntry(ana.scope, other, { month: '2027-02', scope: 'all' })
    expect(await entryRows(ana.scope)).toHaveLength(0)
  })

  it('is a no-op for another user', async () => {
    await expect(deleteEntry(bia.scope, id, null)).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    await expect(deleteEntry(bia.scope, id, { month: '2027-01', scope: 'one' })).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    expect(await entryRows(ana.scope)).toHaveLength(1)
    await expect(deleteEntry(ana.scope, id, { month: '2026-10', scope: 'one' })).resolves.toEqual({
      ok: false,
      reason: 'no_occurrence',
    })
  })

  it('never deletes another user’s rows through the RPC', async () => {
    const { error } = await bia.db.rpc('apply_entry_changes', {
      p_space_id: ana.scope.spaceId,
      p_changes: { delete_entries: [id] },
    })
    expect(error).toBeNull()
    expect(await entryRows(ana.scope)).toHaveLength(1)
  })
})

describe('banks and accounts', () => {
  it('creates idempotently and updates only the owner’s rows', async () => {
    const bankId = randomUUID()
    await createBank(ana.scope, { id: bankId, name: 'Nubank' })
    await createBank(ana.scope, { id: bankId, name: 'Nubank' })
    expect((await listBanks(ana.scope)).map((b) => [b.name, b.sort])).toEqual([
      ['BTG', 0],
      ['Nubank', 1],
    ])
    await expect(updateBank(bia.scope, { id: bankId, name: 'Hack' })).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    await expect(updateBank(ana.scope, { id: bankId, name: 'Nu' })).resolves.toMatchObject({
      ok: true,
    })

    await expect(
      createAccount(bia.scope, {
        id: randomUUID(),
        bankId,
        name: 'X',
        type: 'checking',
        openingBalanceCents: 0,
      }),
    ).resolves.toEqual({ ok: false, reason: 'invalid_reference' })

    const base = {
      id: ana.accountId,
      name: 'Conta principal',
      type: 'checking' as const,
      openingBalanceCents: 5,
    }
    await expect(updateAccount(bia.scope, { ...base, archived: true })).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    const archivedAt = async () =>
      rows(await adminDb().from('accounts').select('archived_at').eq('id', ana.accountId))[0]
        ?.archived_at
    await updateAccount(ana.scope, { ...base, archived: true })
    const first = await archivedAt()
    expect(first).not.toBeNull()
    await updateAccount(ana.scope, { ...base, archived: true })
    await setAccountArchived(ana.scope, { id: ana.accountId, archived: true })
    expect(await archivedAt()).toEqual(first)
    await updateAccount(ana.scope, { ...base, archived: false })
    const listed = (await listAccounts(ana.scope)).find((a) => a.id === ana.accountId)
    expect(listed).toMatchObject({
      name: 'Conta principal',
      openingBalanceCents: 5,
      archived: false,
    })
    expect((await listBanks(bia.scope)).map((b) => b.name)).toEqual(['BTG'])
  })
})
