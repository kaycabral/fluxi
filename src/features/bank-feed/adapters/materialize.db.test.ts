import { sql } from '@/db/local-sql'
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import type { FeedAccountRow, FeedTransactionRow } from '@/features/bank-feed/core/feed'
import type { Scope } from '@/features/spaces/core/space'
import { beforeEach, describe, expect, it } from 'vitest'
import { materializeSpace, syncFeedAccount } from './feed.write'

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

const TODAY = '2026-11-25'

let anaUser: TestUser
let biaUser: TestUser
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
  counterpartyName: null,
  partyKey: null,
  counterpartyDocument: null,
  merchantMcc: null,
  occurredAt: null,
  bankOrder: null,
  ...over,
})

/**
 * Sync one feed account. These tests drive the mapping by hand, so a feed
 * account nobody decided is marked as the user's "Não vincular" (`manual`):
 * the auto-link (`autolink.pg.test.ts`) stays out of the way.
 */
async function feed(scope: Scope, acc: FeedAccountRow, rows: FeedTransactionRow[]) {
  const done = await syncFeedAccount(adminDb(), scope, {
    source: 'pluggy',
    account: acc,
    transactions: rows,
    coveredFrom: '2026-01-01',
  })
  await sql`
    update bank_feed_accounts set mapping_source = 'manual'
    where space_id = ${scope.spaceId} and mapping_source is null`
  return done
}

const materialize = (scope: Scope = ana) => materializeSpace(adminDb(), scope, TODAY)

async function map(scope: Scope, externalId: string, accountId: string) {
  await sql`
    update bank_feed_accounts set account_id = ${accountId}, mapping_source = 'manual'
    where space_id = ${scope.spaceId} and external_id = ${externalId}`
}

async function seedAccounts(scope: Scope) {
  const [bank] = await sql<{ id: string }>`
    insert into banks (user_id, space_id, name)
    values (${scope.userId}, ${scope.spaceId}, 'BTG') returning id`
  if (bank === undefined) throw new Error('bank not created')
  const rows = await sql<{ id: string }>`
    insert into accounts (user_id, space_id, bank_id, name, type, opening_balance_cents)
    values (${scope.userId}, ${scope.spaceId}, ${bank.id}, 'Conta', 'checking', 0),
      (${scope.userId}, ${scope.spaceId}, ${bank.id}, 'Cartão', 'credit', 0)
    returning id`
  const [checking, card] = rows
  if (checking === undefined || card === undefined) throw new Error('accounts not created')
  return { checking: checking.id, card: card.id }
}

const entriesOf = (scope: Scope) =>
  sql<EntryRow>`select * from entries where space_id = ${scope.spaceId} order by description`

const linksOf = (scope: Scope) =>
  sql<LinkRow>`select * from bank_entry_links where space_id = ${scope.spaceId}`

beforeEach(async () => {
  anaUser = await signUp('ana')
  biaUser = await signUp('bia')
  ana = anaUser.scope
  const ids = await seedAccounts(ana)
  checkingId = ids.checking
  cardId = ids.card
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
    const paid = await sql<{ paidOn: string }>`
      select paid_on from occurrence_payments where space_id = ${ana.spaceId}`
    expect(paid.map((p) => p.paidOn).sort()).toEqual(['2026-11-03', '2026-11-05'])
    // The Pluggy category stays on the bank transaction for later categorization.
    const raw = await sql<{ externalId: string; category: string | null }>`
      select external_id, category from bank_transactions where space_id = ${ana.spaceId}`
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
    await sql`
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
    const paid = await sql<{ month: string; paidOn: string }>`
      select month, paid_on from occurrence_payments where space_id = ${ana.spaceId}`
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
    const current = await adminDb().from('entries').select('*').eq('id', id).single()
    if (current.error) throw current.error
    const edit = await anaUser.db.rpc('apply_entry_changes', {
      p_space_id: ana.spaceId,
      p_changes: {
        expect: [{ id, updated_at: current.data.updated_at }],
        undo: { capture: [id] },
        update_entries: [
          { ...current.data, description: 'Farmácia', budget_group: 'essential', tags: ['saúde'] },
        ],
      },
    })
    if (edit.error) throw edit.error
    const [after] = await entriesOf(ana)
    expect(after).toMatchObject({
      description: 'Farmácia',
      budgetGroup: 'essential',
      tags: ['saúde'],
      amountCents: -5000,
      day: 3,
    })
    expect(
      await sql`select 1 from occurrence_payments where space_id = ${ana.spaceId}`,
    ).toHaveLength(1)
    // The edit does not change what the bank owns: the next sync keeps it.
    expect(await materialize()).toMatchObject({ created: 0, removed: 0, updated: 0 })

    // Undo of the edit restores the row and keeps it linked to the bank.
    const token = edit.data
    if (token === null) throw new Error('no undo token')
    const undo = await anaUser.db.rpc('undo_last_action', {
      p_space_id: ana.spaceId,
      p_token: token,
    })
    if (undo.error) throw undo.error
    expect(undo.data).toBe(true)
    expect((await entriesOf(ana)).map((e) => e.description)).toEqual(['Banco t1'])
    expect((await linksOf(ana)).map((l) => l.entryId)).toEqual([id])
    expect(
      await sql`select 1 from occurrence_payments where space_id = ${ana.spaceId}`,
    ).toHaveLength(1)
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
    await sql`update entries set description = 'Fatura' where id = ${payId}`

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
      sql<{ openingBalanceCents: number }>`
        select opening_balance_cents from accounts where id = ${id}`
    const [checking] = await balance(checkingId)
    const [card] = await balance(cardId)
    expect(checking?.openingBalanceCents).toBe(100000 - 150000)
    expect(card?.openingBalanceCents).toBe(-30000 + 12000)

    // What the app reads of it, as each user: the connected accounts and
    // which entries are the bank's (`entry_bank_info`).
    const connected = async (user: TestUser) => {
      const found = await user.db
        .from('bank_feed_accounts')
        .select('account_id')
        .not('account_id', 'is', null)
      if (found.error) throw found.error
      return [...new Set(found.data.map((r) => r.account_id))].sort()
    }
    expect(await connected(anaUser)).toEqual([checkingId, cardId].sort())
    expect(await connected(biaUser)).toEqual([])
    const fromBank = await anaUser.db
      .from('entry_bank_info')
      .select('entry_id')
      .eq('space_id', ana.spaceId)
    expect(fromBank.data).toHaveLength(4)
    const biaView = await biaUser.db.from('entry_bank_info').select('entry_id')
    expect(biaView.data).toHaveLength(0)
  })

  it('refuses another user’s space', async () => {
    await feed(ana, checkingFeed, [tx('t1')])
    await map(ana, 'acc-checking', checkingId)
    await expect(materialize({ userId: biaUser.id, spaceId: ana.spaceId })).rejects.toThrow(
      /unknown space/,
    )
    expect(await materialize(biaUser.scope)).toMatchObject({ created: 0, anchored: 0 })
    expect(await entriesOf(ana)).toHaveLength(0)
  })
})
