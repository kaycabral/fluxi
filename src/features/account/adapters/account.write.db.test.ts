// Account erasure (LGPD) through the Data API, signed in as real users of the
// LOCAL stack: `delete_own_account()` removes the session user and, by
// cascade, every row of it.
import type { Database } from '@/db'
import { adminDb, anonDb, signUp, type TestUser } from '@/db/test-clients'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { deleteAccount } from './account.write'

type Table = keyof Database['public']['Tables']

/** Every app table with a `user_id`. */
const USER_TABLES = [
  'accounts',
  'bank_entry_links',
  'bank_feed_accounts',
  'bank_feed_items',
  'bank_transactions',
  'banks',
  'budget_group_targets',
  'budget_groups',
  'budget_versions',
  'categories',
  'categorization_rules',
  'detected_recurrences',
  'entries',
  'entry_overrides',
  'goals',
  'occurrence_payments',
  'spaces',
  'undo_snapshots',
  'user_settings',
] as const satisfies readonly Table[]

/** Rows of `userId` across every app table (as admin: all rows). */
async function rowsOf(userId: string): Promise<number> {
  let total = 0
  for (const table of USER_TABLES) {
    const { count, error } = await adminDb()
      .from(table)
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
    if (error) throw error
    total += count ?? 0
  }
  return total
}

async function fill(user: TestUser) {
  const owner = { user_id: user.id, space_id: user.scope.spaceId }
  const bankId = randomUUID()
  const accountId = randomUUID()
  await user.db
    .from('banks')
    .insert({ id: bankId, ...owner, name: 'BTG' })
    .throwOnError()
  await user.db
    .from('accounts')
    .insert({ id: accountId, ...owner, bank_id: bankId, name: 'Conta', type: 'checking' })
    .throwOnError()
  await user.db
    .from('entries')
    .insert({
      id: randomUUID(),
      ...owner,
      kind: 'expense',
      description: 'Mercado',
      amount_cents: -1000,
      account_id: accountId,
      start_month: '2026-11-01',
      day: 10,
      recurrence: 'none',
    })
    .throwOnError()
  await user.db
    .from('goals')
    .insert({
      ...owner,
      name: 'Reserva',
      kind: 'emergency',
      budget_group: 'goals',
      start_month: '2026-11-01',
    })
    .throwOnError()
  const admin = adminDb()
  await admin
    .from('bank_feed_items')
    .insert({ user_id: user.id, item_id: `item-${user.id}` })
    .throwOnError()
  const { data: feed } = await admin
    .from('bank_feed_accounts')
    .insert({
      ...owner,
      source: 'pluggy',
      external_id: `ext-${user.id}`,
      item_id: `item-${user.id}`,
      institution: 'Banco X',
      name: 'Conta X',
      type: 'BANK',
      subtype: 'CHECKING_ACCOUNT',
      balance_cents: 100,
      synced_at: '2026-11-01T00:00:00Z',
    })
    .select('id')
    .single()
    .throwOnError()
  await admin
    .from('detected_recurrences')
    .insert({
      ...owner,
      entry_id: randomUUID(),
      match_key: 't:loja',
      kind: 'expense',
      amount_cents: -500,
      day: 1,
      last_on: '2026-10-01',
    })
    .throwOnError()
  await admin
    .from('bank_transactions')
    .insert({
      ...owner,
      feed_account_id: feed.id,
      external_id: `tx-${user.id}`,
      date: '2026-10-01',
      amount_cents: -500,
      description: 'tx',
      status: 'POSTED',
      synced_at: '2026-11-01T00:00:00Z',
    })
    .throwOnError()
}

let ana: TestUser
let bia: TestUser

beforeEach(async () => {
  ana = await signUp('ana')
  bia = await signUp('bia')
  await fill(ana)
  await fill(bia)
})

describe('deleteAccount', () => {
  it('deletes the auth user and every row of it, leaving other users intact', async () => {
    const biaBefore = await rowsOf(bia.id)
    expect(await rowsOf(ana.id)).toBeGreaterThan(5)

    expect(await deleteAccount(ana.id)).toBe(true)

    expect(await rowsOf(ana.id)).toBe(0)
    const { data: gone } = await adminDb().auth.admin.getUserById(ana.id)
    expect(gone.user).toBeNull()
    const { data: profiles } = await adminDb()
      .from('profiles')
      .select('id')
      .in('id', [ana.id, bia.id])
      .throwOnError()
    expect(profiles.map((p) => p.id)).toEqual([bia.id])
    expect(await rowsOf(bia.id)).toBe(biaBefore)
  })

  it('takes the identity from the session only: the anonymous role cannot call it', async () => {
    const { error } = await anonDb().rpc('delete_own_account')
    expect(error?.code).toBe('42501')
    expect(await rowsOf(ana.id)).toBeGreaterThan(5)
  })
})
