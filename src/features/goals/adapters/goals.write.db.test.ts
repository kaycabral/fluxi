// Goals through the Data API, signed in as real users of the LOCAL stack.
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import type { GoalInput } from '@/features/goals/core/schemas'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { listGoals } from './goals.repo'
import { deleteGoal, saveGoal } from './goals.write'

let ana: TestUser
let bia: TestUser

const TRIP: GoalInput = {
  id: null,
  name: 'Viagem',
  kind: 'recurring',
  budgetGroup: 'goals',
  targetCents: 1_200_000,
  targetMonth: '2027-04',
  monthlyCents: 100_000,
  initialCents: 50_000,
  withdrawalBps: 400,
  accountId: null,
}

async function anaAccount(): Promise<string> {
  const owner = { user_id: ana.id, space_id: ana.scope.spaceId }
  const bankId = randomUUID()
  const accountId = randomUUID()
  await ana.db
    .from('banks')
    .insert({ id: bankId, ...owner, name: 'BTG' })
    .throwOnError()
  await ana.db
    .from('accounts')
    .insert({ id: accountId, ...owner, bank_id: bankId, name: 'Caixinha', type: 'investment' })
    .throwOnError()
  return accountId
}

beforeEach(async () => {
  ana = await signUp('ana')
  bia = await signUp('bia')
})

describe('goals', () => {
  it('creates in the seeded Metas group, edits and deletes only in its space', async () => {
    await expect(saveGoal(ana.scope, TRIP, '2026-11')).resolves.toEqual({ ok: true })
    await expect(saveGoal(ana.scope, { ...TRIP, name: 'Carro' }, '2026-11')).resolves.toEqual({
      ok: true,
    })
    const [trip, car] = await listGoals(ana.scope)
    if (trip === undefined) throw new Error('no goal')
    expect(trip).toMatchObject({
      name: 'Viagem',
      budgetGroup: 'goals',
      startMonth: '2026-11',
      sort: 0,
    })
    expect(car).toMatchObject({ name: 'Carro', sort: 1 })
    await expect(listGoals(bia.scope)).resolves.toEqual([])
    await expect(listGoals({ userId: bia.id, spaceId: ana.scope.spaceId })).resolves.toEqual([])
    const edit = { ...TRIP, id: trip.id, monthlyCents: 120_000 }
    await expect(saveGoal(bia.scope, edit, '2026-11')).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    await expect(
      saveGoal({ userId: bia.id, spaceId: ana.scope.spaceId }, edit, '2026-11'),
    ).resolves.toEqual({ ok: false, reason: 'not_found' })
    await saveGoal(ana.scope, edit, '2026-11')
    await expect(listGoals(ana.scope)).resolves.toMatchObject([{ monthlyCents: 120_000 }, {}])
    await expect(deleteGoal(bia.scope, trip.id)).resolves.toMatchObject({ ok: false })
    await expect(deleteGoal(ana.scope, trip.id)).resolves.toEqual({ ok: true })
  })

  it("refuses another space's account and forgets a deleted dedicated account", async () => {
    const accountId = await anaAccount()
    await expect(saveGoal(bia.scope, { ...TRIP, accountId }, '2026-11')).resolves.toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
    await saveGoal(ana.scope, { ...TRIP, accountId }, '2026-11')
    await adminDb().from('accounts').delete().eq('id', accountId).throwOnError()
    await expect(listGoals(ana.scope)).resolves.toMatchObject([{ accountId: null }])
  })
})
