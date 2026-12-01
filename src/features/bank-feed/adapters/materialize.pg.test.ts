import { personalScope, seedUser, truncateFluxiTables } from '@/db/seed'
import { owner } from '@/db/test-database'
import type { FeedAccountRow, FeedTransactionRow } from '@/features/bank-feed/core/pluggy'
import type { Scope } from '@/features/spaces/core/space'
import { requireEnv } from '@cbrl/env'
import postgres, { type TransactionSql } from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { syncFeedAccount } from './feed.write'
import { materializeSpace } from './sync'

type EntryRow = {
  id: string
  kind: string
  description: string
  amountCents: number
  accountId: string
  toAccountId: string | null
  categoryId: string | null
  budgetGroup: string | null
  tags: string[]
  startMonth: string
  day: number
  recurrence: string
}
type LinkRow = { entryId: string | null }

const ANA = '11111111-1111-4111-8111-111111111111'
const BIA = '22222222-2222-4222-8222-222222222222'
const TODAY = '2026-11-25'

const db = owner

/**
 * Runs `run` in a transaction as the signed-in `userId` (`authenticated` with
 * its JWT claims), as the app's Data API requests do.
 */
async function asUser<T>(userId: string, run: (tx: TransactionSql) => Promise<T>): Promise<T> {
  const results: T[] = []
  await db().begin(async (tx) => {
    await tx`set local role authenticated`
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: 'authenticated' })}, true)`
    results.push(await run(tx))
  })
  const [result] = results
  if (result === undefined) throw new Error('asUser: no result')
  return result
}
/** Exactly like the Edge Function: postgres.js as the `fluxi_sync` role. */
const asSync = postgres(requireEnv('POSTGRES_URL'), { prepare: false, max: 1 })

let ana: Scope
let checkingId: string
let cardId: string

const checkingFeed: FeedAccountRow = {
  externalId: 'acc-checking',
  itemId: 'item-1',
  institution: 'BTG',
  name: 'Conta',
  type: 'BANK',
  subtype: 'CHECKING_ACCOUNT',
  balanceCents: 100000,
  numberHint: null,
  cardStatus: null,
  holderType: null,
  holderKey: null,
}
const cardFeed: FeedAccountRow = {
  ...checkingFeed,
  externalId: 'acc-card',
  name: 'Cartão',
  type: 'CREDIT',
  subtype: 'CREDIT_CARD',
  // The open bill, owed.
  balanceCents: 30000,
}

const tx = (externalId: string, over: Partial<FeedTransactionRow> = {}): FeedTransactionRow => ({
  externalId,
  date: '2026-11-10',
  amountCents: -5000,
  description: `Banco ${externalId}`,
  status: 'POSTED',
  category: null,
  operationType: null,
  installmentNumber: null,
  totalInstallments: null,
  billMonth: null,
  merchantName: null,
  merchantCategory: null,
  ...over,
})

/**
 * Sync one feed account. These tests drive the mapping by hand, so a feed
 * account nobody decided is marked as the user's "Não vincular" (`manual`):
 * the auto-link (`autolink.pg.test.ts`) stays out of the way.
 */
async function feed(scope: Scope, acc: FeedAccountRow, rows: FeedTransactionRow[]) {
  const done = await syncFeedAccount(asSync, scope, {
    source: 'pluggy',
    account: acc,
    transactions: rows,
    coveredFrom: '2026-01-01',
  })
  await db()`
    update bank_feed_accounts set mapping_source = 'manual'
    where space_id = ${scope.spaceId} and mapping_source is null`
  return done
}

const materialize = (scope: Scope = ana) => materializeSpace(asSync, scope, TODAY)

async function map(scope: Scope, externalId: string, accountId: string) {
  await db()`
    update bank_feed_accounts set account_id = ${accountId}, mapping_source = 'manual'
    where space_id = ${scope.spaceId} and external_id = ${externalId}`
}

async function seedAccounts(scope: Scope) {
  const [bank] = await db()<{ id: string }[]>`
    insert into banks (user_id, space_id, name)
    values (${scope.userId}, ${scope.spaceId}, 'BTG') returning id`
  if (bank === undefined) throw new Error('bank not created')
  const rows = await db()<{ id: string }[]>`
    insert into accounts (user_id, space_id, bank_id, name, type, opening_balance_cents)
    values (${scope.userId}, ${scope.spaceId}, ${bank.id}, 'Conta', 'checking', 0),
      (${scope.userId}, ${scope.spaceId}, ${bank.id}, 'Cartão', 'credit', 0)
    returning id`
  const [checking, card] = rows
  if (checking === undefined || card === undefined) throw new Error('accounts not created')
  return { checking: checking.id, card: card.id }
}

const entriesOf = (scope: Scope) =>
  db()<EntryRow[]>`select * from entries where space_id = ${scope.spaceId} order by description`

const linksOf = (scope: Scope) =>
  db()<LinkRow[]>`select * from bank_entry_links where space_id = ${scope.spaceId}`

beforeAll(async () => {
  await asSync`set role fluxi_sync`
})

beforeEach(async () => {
  await truncateFluxiTables(db())
  await seedUser(db(), { id: ANA, email: 'ana@example.test' })
  await seedUser(db(), { id: BIA, email: 'bia@example.test' })
  ana = await personalScope(db(), ANA)
  const ids = await seedAccounts(ana)
  checkingId = ids.checking
  cardId = ids.card
})

afterAll(async () => {
  await truncateFluxiTables(db())
  await asSync.end()
})

describe('materialize_bank_feed (Postgres)', () => {
  it('only materializes mapped accounts, as one-off paid entries, idempotently', async () => {
    await feed(ana, checkingFeed, [
      tx('t1', { amountCents: -5000, date: '2026-11-03' }),
      tx('t2', { amountCents: 250000, date: '2026-11-05', category: 'Salary' }),
    ])
    expect(await materialize()).toMatchObject({ created: 0 })
    expect(await entriesOf(ana)).toHaveLength(0)

    await map(ana, 'acc-checking', checkingId)
    expect(await materialize()).toEqual({
      removed: 0,
      transfers: 0,
      created: 2,
      updated: 0,
      anchored: 1,
      linked: 0,
      split: 0,
      categorized: 0,
      named: 0,
    })
    const rows = await entriesOf(ana)
    expect(
      rows.map((e) => [e.description, e.kind, e.amountCents, e.startMonth, e.day, e.recurrence]),
    ).toEqual([
      ['Banco t1', 'expense', -5000, '2026-11-01', 3, 'none'],
      ['Banco t2', 'income', 250000, '2026-11-01', 5, 'none'],
    ])
    expect(rows.every((e) => e.categoryId === null && e.budgetGroup === null)).toBe(true)
    const paid = await db()<{ paidOn: string }[]>`select paid_on from occurrence_payments`
    expect(paid.map((p) => p.paidOn).sort()).toEqual(['2026-11-03', '2026-11-05'])
    // The Pluggy category stays on the bank transaction for later categorization.
    const raw = await db()<{ externalId: string; category: string | null }[]>`
      select external_id, category from bank_transactions`
    expect(raw.find((r) => r.externalId === 't2')?.category).toBe('Salary')

    expect(await materialize()).toEqual({
      removed: 0,
      transfers: 0,
      created: 0,
      updated: 0,
      anchored: 0,
      linked: 0,
      split: 0,
      categorized: 0,
      named: 0,
    })
    expect(await entriesOf(ana)).toHaveLength(2)
    expect(await linksOf(ana)).toHaveLength(2)
  })

  it('re-syncs the bank fields and never the user fields', async () => {
    await map(ana, 'acc-checking', checkingId)
    await feed(ana, checkingFeed, [tx('t1', { date: '2026-11-03' })])
    await map(ana, 'acc-checking', checkingId)
    await materialize()
    const [entry] = await entriesOf(ana)
    await db()`
      update entries set description = 'Farmácia', budget_group = 'essential'
      where id = ${entry!.id}`

    await feed(ana, checkingFeed, [tx('t1', { date: '2026-12-02', amountCents: -6100 })])
    expect(await materialize()).toMatchObject({ created: 0, updated: 1 })
    const [after] = await entriesOf(ana)
    expect(after).toMatchObject({
      id: entry!.id,
      description: 'Farmácia',
      budgetGroup: 'essential',
      amountCents: -6100,
      startMonth: '2026-12-01',
      day: 2,
    })
    const paid = await db()<{ month: string; paidOn: string }[]>`
      select month, paid_on from occurrence_payments`
    expect(paid.map((p) => [p.month, p.paidOn])).toEqual([['2026-12-01', '2026-12-02']])
  })

  it('lets the user edit a bank entry and undo it, keeping it linked to the bank', async () => {
    await feed(ana, checkingFeed, [tx('t1', { date: '2026-11-03' })])
    await map(ana, 'acc-checking', checkingId)
    await materialize()
    const [row] = await entriesOf(ana)
    const id = row!.id
    // The user's fields only, as the app's ledger write sends them (the bank
    // lock itself is the app's, proven by the Data API suite).
    const [edited] = await asUser(
      ANA,
      (tx) => tx<{ token: string | null }[]>`
      select public.apply_entry_changes(${ana.spaceId}, jsonb_build_object(
        'expect', jsonb_build_array(jsonb_build_object('id', e.id, 'updated_at', e.updated_at)),
        'undo', jsonb_build_object('capture', jsonb_build_array(e.id)),
        'update_entries', jsonb_build_array(to_jsonb(e) || jsonb_build_object(
          'description', 'Farmácia', 'budget_group', 'essential',
          'tags', jsonb_build_array('saúde')))
      )) as token
      from entries e where e.id = ${id}`,
    )
    const [after] = await entriesOf(ana)
    expect(after).toMatchObject({
      description: 'Farmácia',
      budgetGroup: 'essential',
      tags: ['saúde'],
      amountCents: -5000,
      day: 3,
    })
    expect(await db()`select 1 from occurrence_payments`).toHaveLength(1)
    // The edit does not change what the bank owns: the next sync keeps it.
    expect(await materialize()).toMatchObject({ created: 0, removed: 0, updated: 0 })

    // Undo of the edit restores the row and keeps it linked to the bank.
    const token = edited?.token
    if (token === null || token === undefined) throw new Error('no undo token')
    const [undone] = await asUser(
      ANA,
      (tx) => tx<{ ok: boolean }[]>`
      select public.undo_last_action(${ana.spaceId}, ${token}) as ok`,
    )
    expect(undone?.ok).toBe(true)
    expect((await entriesOf(ana)).map((e) => e.description)).toEqual(['Banco t1'])
    expect((await linksOf(ana)).map((l) => l.entryId)).toEqual([id])
    expect(await db()`select 1 from occurrence_payments`).toHaveLength(1)
    expect(await materialize()).toMatchObject({ created: 0, removed: 0 })
  })

  it('deletes the entry of a transaction the bank removed', async () => {
    await feed(ana, checkingFeed, [tx('t1'), tx('t2')])
    await map(ana, 'acc-checking', checkingId)
    await materialize()

    await feed(ana, checkingFeed, [tx('t1')])
    expect(await materialize()).toMatchObject({ removed: 1 })
    expect((await entriesOf(ana)).map((e) => e.description)).toEqual(['Banco t1'])
    expect(await linksOf(ana)).toHaveLength(1)
  })

  it('pairs a card bill payment into one transfer, even when one side arrives later', async () => {
    await feed(ana, checkingFeed, [
      tx('pay', { amountCents: -30000, date: '2026-11-10', category: 'Credit card payment' }),
      // Same amount and distance, no signal: never a transfer.
      tx('pix', { amountCents: -30000, date: '2026-11-12' }),
    ])
    await map(ana, 'acc-checking', checkingId)
    await materialize()
    expect((await entriesOf(ana)).map((e) => e.kind)).toEqual(['expense', 'expense'])
    const payId = (await entriesOf(ana)).find((e) => e.description === 'Banco pay')!.id
    await db()`update entries set description = 'Fatura' where id = ${payId}`

    await feed(ana, cardFeed, [
      tx('bill', { amountCents: 30000, date: '2026-11-11', operationType: 'PAGAMENTO_FATURA' }),
      tx('buy', { amountCents: -2000, date: '2026-11-11' }),
    ])
    await map(ana, 'acc-card', cardId)
    expect(await materialize()).toMatchObject({ transfers: 1, created: 1 })
    const rows = await entriesOf(ana)
    const transfer = rows.find((e) => e.kind === 'transfer')
    expect(transfer).toMatchObject({
      id: payId,
      description: 'Fatura',
      amountCents: -30000,
      accountId: checkingId,
      toAccountId: cardId,
    })
    expect(rows.filter((e) => e.kind === 'transfer')).toHaveLength(1)
    expect((await linksOf(ana)).filter((l) => l.entryId === payId)).toHaveLength(2)

    // Stable across syncs.
    expect(await materialize()).toMatchObject({ transfers: 0, created: 0, updated: 0 })
  })

  it('anchors the balances to the bank, credit cards as debt', async () => {
    await feed(ana, checkingFeed, [
      tx('in', { amountCents: 200000, date: '2026-11-05' }),
      tx('out', { amountCents: -50000, date: '2026-11-20' }),
      // Future-dated: projected after today, not part of today's balance.
      tx('later', { amountCents: -1000, date: '2026-11-28' }),
    ])
    await feed(ana, cardFeed, [tx('buy', { amountCents: -12000, date: '2026-11-15' })])
    await map(ana, 'acc-checking', checkingId)
    await map(ana, 'acc-card', cardId)
    await materialize()

    const balance = (id: string) =>
      db()<{ openingBalanceCents: number }[]>`
        select opening_balance_cents from accounts where id = ${id}`
    const [checking] = await balance(checkingId)
    const [card] = await balance(cardId)
    expect(checking?.openingBalanceCents).toBe(100000 - 150000)
    expect(card?.openingBalanceCents).toBe(-30000 + 12000)

    // What the app reads of it, as each user: the connected accounts and
    // which entries are the bank's (`entry_bank_info`).
    const connected = (userId: string) =>
      asUser(
        userId,
        (tx) => tx<{ accountId: string }[]>`
        select distinct account_id from bank_feed_accounts
        where account_id is not null order by account_id`,
      )
    expect((await connected(ANA)).map((r) => r.accountId)).toEqual([checkingId, cardId].sort())
    expect(await connected(BIA)).toEqual([])
    const fromBank = await asUser(
      ANA,
      (tx) => tx`
      select entry_id from entry_bank_info where space_id = ${ana.spaceId}`,
    )
    expect(fromBank).toHaveLength(4)
    expect(await asUser(BIA, (tx) => tx`select entry_id from entry_bank_info`)).toHaveLength(0)
  })

  it('keeps fluxi_sync away from the ledger and refuses another user’s space', async () => {
    await expect(asSync`select 1 from entries limit 1`).rejects.toThrow(/permission denied/)
    await expect(asSync`select 1 from accounts limit 1`).rejects.toThrow(/permission denied/)
    await expect(asSync`select 1 from bank_entry_links limit 1`).rejects.toThrow(
      /permission denied/,
    )
    await expect(
      asSync`select * from private.mapped_bank_transactions(${ANA}::uuid, ${ana.spaceId}::uuid)`,
    ).rejects.toThrow(/permission denied/)

    await feed(ana, checkingFeed, [tx('t1')])
    await map(ana, 'acc-checking', checkingId)
    await expect(materialize({ userId: BIA, spaceId: ana.spaceId })).rejects.toThrow(
      /unknown space/,
    )
    const bia = await personalScope(db(), BIA)
    expect(await materialize(bia)).toMatchObject({ created: 0, anchored: 0 })
    expect(await entriesOf(ana)).toHaveLength(0)

    const asApi = postgres(requireEnv('POSTGRES_URL'), { prepare: false, max: 1 })
    try {
      await asApi`set role authenticated`
      await expect(
        asApi`select private.materialize_bank_feed(${ANA}::uuid, ${ana.spaceId}::uuid, ${TODAY}::date)`,
      ).rejects.toThrow(/permission denied/)
    } finally {
      await asApi.end()
    }
  })
})
