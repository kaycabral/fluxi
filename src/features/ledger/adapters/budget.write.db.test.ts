// Budget writes through the Data API, signed in as real users of the LOCAL
// stack (`pnpm test:integration`).
import { signUp, type TestUser } from '@/db/test-clients'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createBudgetGroup,
  deleteBudgetVersion,
  removeBudgetGroup,
  saveBudgetVersion,
  updateBudgetGroup,
} from './budget.write'
import { listBudgetGroups, listBudgetVersions } from './ledger.repo'

let ana: TestUser
let bia: TestUser

beforeEach(async () => {
  ana = await signUp('ana')
  bia = await signUp('bia')
})

/** An expense of Ana in `budgetGroup`, inserted as Ana; the error when refused. */
async function anaEntry(budgetGroup: string) {
  const { db, scope } = ana
  const owner = { user_id: scope.userId, space_id: scope.spaceId }
  const bankId = randomUUID()
  const accountId = randomUUID()
  await db
    .from('banks')
    .insert({ id: bankId, ...owner, name: 'BTG' })
    .throwOnError()
  await db
    .from('accounts')
    .insert({ id: accountId, ...owner, bank_id: bankId, name: 'Conta', type: 'checking' })
    .throwOnError()
  const { error } = await db.from('entries').insert({
    id: randomUUID(),
    ...owner,
    kind: 'expense',
    description: 'Passagem',
    amount_cents: -10000,
    account_id: accountId,
    budget_group: budgetGroup,
    start_month: '2026-12-01',
    day: 10,
    recurrence: 'none',
  })
  return error
}

describe('budgetGroups', () => {
  it('creates a budget group at the end of the list, only for the user', async () => {
    const created = await createBudgetGroup(ana.scope, { name: 'Viagens', color: 'plum' })
    expect(created.ok).toBe(true)
    const budgetGroups = await listBudgetGroups(ana.scope)
    expect(budgetGroups.at(-1)).toMatchObject({
      key: created.key,
      name: 'Viagens',
      color: 'plum',
      goal: 'limit',
      sort: 6,
      archived: false,
    })
    await expect(listBudgetGroups(bia.scope)).resolves.toHaveLength(6)
  })

  it('renames, recolors and changes the goal; never another user’s budget group', async () => {
    await expect(
      updateBudgetGroup(ana.scope, {
        key: 'comfort',
        name: 'Lazer',
        color: 'wine',
        goal: 'minimum',
      }),
    ).resolves.toEqual({ ok: true })
    expect((await listBudgetGroups(ana.scope)).find((p) => p.key === 'comfort')).toMatchObject({
      name: 'Lazer',
      color: 'wine',
      goal: 'minimum',
    })
    expect((await listBudgetGroups(bia.scope)).find((p) => p.key === 'comfort')?.name).toBe(
      'Conforto',
    )
    await expect(updateBudgetGroup(ana.scope, { key: 'p_missing', name: 'X' })).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    // Bia's scope pointed at Ana's space: RLS hides it.
    await expect(
      updateBudgetGroup(
        { userId: bia.id, spaceId: ana.scope.spaceId },
        { key: 'comfort', name: 'Hijack' },
      ),
    ).resolves.toEqual({ ok: false, reason: 'not_found' })
  })

  it('refuses a color another group has, archived or not; other spaces do not count', async () => {
    const taken = { ok: false, reason: 'color_taken' }
    await expect(createBudgetGroup(ana.scope, { name: 'X', color: 'violet' })).resolves.toEqual(
      taken,
    )
    await expect(
      updateBudgetGroup(ana.scope, { key: 'comfort', color: 'violet' }),
    ).resolves.toEqual(taken)
    await removeBudgetGroup(ana.scope, 'essential')
    await expect(
      updateBudgetGroup(ana.scope, { key: 'comfort', color: 'violet' }),
    ).resolves.toEqual(taken)
    await expect(createBudgetGroup(ana.scope, { name: 'X', color: 'plum' })).resolves.toMatchObject(
      { ok: true },
    )
    await expect(createBudgetGroup(bia.scope, { name: 'X', color: 'plum' })).resolves.toMatchObject(
      { ok: true },
    )
  })

  it('deletes an unused budget group but archives one with history, which can come back', async () => {
    const { key } = await createBudgetGroup(ana.scope, { name: 'Viagens', color: 'plum' })
    if (key === undefined) throw new Error('no key')
    await expect(removeBudgetGroup(ana.scope, key)).resolves.toEqual({
      ok: true,
      outcome: 'deleted',
    })
    expect((await listBudgetGroups(ana.scope)).some((p) => p.key === key)).toBe(false)

    // "Essencial" is the default budget group of seeded categories: archived, not deleted.
    await expect(removeBudgetGroup(ana.scope, 'essential')).resolves.toEqual({
      ok: true,
      outcome: 'archived',
    })
    expect((await listBudgetGroups(ana.scope)).find((p) => p.key === 'essential')?.archived).toBe(
      true,
    )
    await updateBudgetGroup(ana.scope, { key: 'essential', archived: false })
    expect((await listBudgetGroups(ana.scope)).find((p) => p.key === 'essential')?.archived).toBe(
      false,
    )

    await expect(removeBudgetGroup(bia.scope, key)).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    await expect(
      removeBudgetGroup({ userId: bia.id, spaceId: ana.scope.spaceId }, 'comfort'),
    ).resolves.toEqual({ ok: false, reason: 'not_found' })
  })

  it('archives a budget group that only entries use', async () => {
    const { key } = await createBudgetGroup(ana.scope, { name: 'Viagens', color: 'plum' })
    if (key === undefined) throw new Error('no key')
    await expect(anaEntry(key)).resolves.toBeNull()
    await expect(removeBudgetGroup(ana.scope, key)).resolves.toEqual({
      ok: true,
      outcome: 'archived',
    })
    const { data } = await ana.db
      .from('entries')
      .select('budget_group')
      .eq('space_id', ana.scope.spaceId)
      .throwOnError()
    expect(data?.map((e) => e.budget_group)).toEqual([key])
  })

  it('refuses an entry or a category pointing at another user’s budget group', async () => {
    const { key } = await createBudgetGroup(bia.scope, { name: 'Da Bia', color: 'plum' })
    if (key === undefined) throw new Error('no key')
    await expect(anaEntry(key)).resolves.toMatchObject({ code: '23503' })
    // Categories are seeded by the database: the user cannot insert any.
    const { error } = await ana.db.from('categories').insert({
      user_id: ana.id,
      space_id: ana.scope.spaceId,
      group_name: 'X',
      name: 'Y',
      default_budget_group: key,
    })
    expect(error).not.toBeNull()
  })
})

describe('budget versions', () => {
  it('starts every user with one version holding the default targets', async () => {
    const [version] = await listBudgetVersions(ana.scope)
    expect(version?.targets.essential).toBe(5000)
  })

  it('creates a version from a month and edits its targets, within 100%', async () => {
    const created = await saveBudgetVersion(ana.scope, {
      id: null,
      startsMonth: '2027-03',
      targets: { essential: 4000, investment: 2000, comfort: 0 },
    })
    expect(created.ok).toBe(true)
    let versions = await listBudgetVersions(ana.scope)
    expect(versions.map((p) => p.startsMonth)).toHaveLength(2)
    expect(versions.at(-1)).toMatchObject({
      startsMonth: '2027-03',
      targets: { essential: 4000, investment: 2000 },
    })

    await expect(
      saveBudgetVersion(ana.scope, {
        id: created.id ?? null,
        startsMonth: '2027-04',
        targets: { essential: 5000 },
      }),
    ).resolves.toMatchObject({ ok: true })
    versions = await listBudgetVersions(ana.scope)
    expect(versions.at(-1)).toMatchObject({ startsMonth: '2027-04', targets: { essential: 5000 } })

    await expect(
      saveBudgetVersion(ana.scope, {
        id: null,
        startsMonth: '2027-05',
        targets: { a: 6000, b: 5000 },
      }),
    ).resolves.toEqual({ ok: false, reason: 'over_budget' })
    await expect(listBudgetVersions(bia.scope)).resolves.toHaveLength(1)
  })

  it('refuses two versions starting in the same month and targets of unknown budget groups', async () => {
    const [first] = await listBudgetVersions(ana.scope)
    if (first === undefined) throw new Error('no version')
    await expect(
      saveBudgetVersion(ana.scope, { id: null, startsMonth: first.startsMonth, targets: {} }),
    ).resolves.toEqual({ ok: false, reason: 'duplicate_version' })
    const { key } = await createBudgetGroup(bia.scope, { name: 'Da Bia', color: 'plum' })
    await expect(
      saveBudgetVersion(ana.scope, {
        id: null,
        startsMonth: '2030-01',
        targets: { [key ?? '']: 100 },
      }),
    ).resolves.toEqual({ ok: false, reason: 'invalid_reference' })
    await expect(
      saveBudgetVersion(bia.scope, { id: first.id, startsMonth: '2030-01', targets: {} }),
    ).resolves.toEqual({ ok: false, reason: 'not_found' })
    // Nothing of the refused saves was left behind.
    await expect(listBudgetVersions(ana.scope)).resolves.toHaveLength(1)
  })

  it('deletes a version but never the last one', async () => {
    const [first] = await listBudgetVersions(ana.scope)
    if (first === undefined) throw new Error('no version')
    await expect(deleteBudgetVersion(ana.scope, first.id)).resolves.toEqual({
      ok: false,
      reason: 'last_version',
    })
    const created = await saveBudgetVersion(ana.scope, {
      id: null,
      startsMonth: '2030-01',
      targets: {},
    })
    await expect(deleteBudgetVersion(bia.scope, created.id ?? randomUUID())).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    await expect(deleteBudgetVersion(ana.scope, first.id)).resolves.toEqual({ ok: true })
    await expect(listBudgetVersions(ana.scope)).resolves.toHaveLength(1)
  })

  it('drops a deleted budget group from every version', async () => {
    const { key } = await createBudgetGroup(ana.scope, { name: 'Viagens', color: 'plum' })
    if (key === undefined) throw new Error('no key')
    const [version] = await listBudgetVersions(ana.scope)
    if (version === undefined) throw new Error('no version')
    await saveBudgetVersion(ana.scope, {
      id: version.id,
      startsMonth: version.startsMonth,
      targets: { ...version.targets, essential: 2300, [key]: 1000 },
    })
    await removeBudgetGroup(ana.scope, key)
    const [after] = await listBudgetVersions(ana.scope)
    expect(after?.targets[key]).toBeUndefined()
  })
})
