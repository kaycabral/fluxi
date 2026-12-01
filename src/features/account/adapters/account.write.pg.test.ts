import { fluxiDb, personalScope, seedUser, truncateFluxiTables } from '@/db'
import { ownerDb } from '@/db/owner'
import {
  accounts,
  banks,
  entries,
  profiles,
  spaces,
  undoSnapshots,
  userSettings,
} from '@/db/schema'
import { bankFeedAccounts, bankFeedItems, bankTransactions } from '@/db/schema-bank-feed'
import { goals } from '@/db/schema-goals'
import type { Scope } from '@/features/spaces/core/space'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteAccount } from './account.write'

const ANA = '11111111-1111-4111-8111-111111111111'
const BIA = '22222222-2222-4222-8222-222222222222'
const db = () => fluxiDb.db()
const owner = () => ownerDb.db()

/** Every app table with a `user_id`, counted per user (as the owner: all rows). */
async function rowsOf(userId: string): Promise<number> {
  const { rows } = await owner().execute<{ n: number }>(sql`
    select coalesce(sum((xpath('/row/n/text()',
      query_to_xml(format('select count(*) as n from public.%I where user_id = %L', c.table_name, ${userId}::text),
      false, true, '')))[1]::text::int), 0)::int as n
    from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'user_id'`)
  return rows[0]?.n ?? 0
}

async function fill(scope: Scope) {
  const [bank] = await db()
    .insert(banks)
    .values({ ...scope, name: 'BTG' })
    .returning()
  if (bank === undefined) throw new Error('no bank')
  const [account] = await db()
    .insert(accounts)
    .values({ ...scope, bankId: bank.id, name: 'Conta', type: 'checking', openingBalanceCents: 0 })
    .returning()
  if (account === undefined) throw new Error('no account')
  await db()
    .insert(entries)
    .values({
      ...scope,
      kind: 'expense',
      description: 'Mercado',
      amountCents: -1000,
      accountId: account.id,
      startMonth: '2026-11-01',
      day: 10,
      recurrence: 'none',
    })
  await db()
    .insert(bankFeedItems)
    .values({ userId: scope.userId, itemId: `item-${scope.userId}` })
  const [feed] = await db()
    .insert(bankFeedAccounts)
    .values({
      ...scope,
      source: 'pluggy',
      externalId: `ext-${scope.userId}`,
      itemId: `item-${scope.userId}`,
      institution: 'Banco X',
      name: 'Conta X',
      type: 'BANK',
      subtype: 'CHECKING_ACCOUNT',
      balanceCents: 100,
      syncedAt: new Date('2026-11-01T00:00:00Z'),
    })
    .returning()
  if (feed === undefined) throw new Error('no feed account')
  await db()
    .insert(bankTransactions)
    .values({
      ...scope,
      feedAccountId: feed.id,
      externalId: `tx-${scope.userId}`,
      date: '2026-10-01',
      amountCents: -500,
      description: 'tx',
      status: 'POSTED',
      syncedAt: new Date('2026-11-01T00:00:00Z'),
    })
}

beforeEach(async () => {
  await truncateFluxiTables(owner())
  await seedUser(owner(), { id: ANA, email: 'ana@example.com' })
  await seedUser(owner(), { id: BIA, email: 'bia@example.com' })
  await fill(await personalScope(db(), ANA))
  await fill(await personalScope(db(), BIA))
})

afterAll(async () => {
  await fluxiDb.close()
  await ownerDb.close()
})

describe('deleteAccount', () => {
  it('deletes the auth user and every row of it, leaving other users intact', async () => {
    const biaBefore = await rowsOf(BIA)
    expect(await rowsOf(ANA)).toBeGreaterThan(5)

    expect(await deleteAccount(ANA)).toBe(true)

    expect(await rowsOf(ANA)).toBe(0)
    const { rows } = await owner().execute<{ id: string }>(
      sql`select id from auth.users order by email`,
    )
    expect(rows.map((r) => r.id)).toEqual([BIA])
    expect(await owner().select().from(profiles).where(eq(profiles.id, ANA))).toEqual([])
    expect(await owner().select().from(spaces).where(eq(spaces.userId, ANA))).toEqual([])
    expect(await rowsOf(BIA)).toBe(biaBefore)
    expect(
      await owner().select().from(userSettings).where(eq(userSettings.userId, BIA)),
    ).not.toEqual([])
    // Tables the cascade must reach (covered by rowsOf; named for readability).
    for (const t of [goals, undoSnapshots, bankTransactions]) {
      expect(await owner().select().from(t).where(eq(t.userId, ANA))).toEqual([])
    }
  })

  it('returns false for an unknown user and touches nothing', async () => {
    const before = (await rowsOf(ANA)) + (await rowsOf(BIA))
    expect(await deleteAccount('33333333-3333-4333-8333-333333333333')).toBe(false)
    expect((await rowsOf(ANA)) + (await rowsOf(BIA))).toBe(before)
  })

  it('is executable by the app role only, not by the API roles', async () => {
    const { rows } = await owner().execute<{ role: string; can: boolean }>(sql`
      select r as role, has_function_privilege(r, 'private.delete_account(uuid)', 'EXECUTE') as can
      from unnest(array['fluxi_app', 'anon', 'authenticated', 'service_role', 'fluxi_sync']) r
      where exists (select 1 from pg_roles where rolname = r)
      order by 1`)
    expect(rows.filter((r) => r.can).map((r) => r.role)).toEqual(['fluxi_app'])
  })
})
