import { dropSeededUsers, seedAuthUser, sql } from '@/db/local-sql'
import { adminDb, signUp } from '@/db/test-clients'
import type { FeedAccountRow, FeedTransactionRow } from '@/features/bank-feed/core/feed'
import type { Scope } from '@/features/spaces/core/space'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { syncFeedAccount } from './feed.write'

type Txn = { externalId: string; status: string; amountCents: number; spaceId: string }
type Feed = { userId: string; spaceId: string; balanceCents: number; accountId: string | null }

let anaScope: Scope
let biaScope: Scope

/** The writer runs exactly as in the Edge Function: supabase-js with the secret key. */
const sync = (scope: Scope, acc: FeedAccountRow, transactions: FeedTransactionRow[]) =>
  syncFeedAccount(adminDb(), scope, {
    source: 'pluggy',
    account: acc,
    transactions,
    coveredFrom: '2026-01-01',
  })

const account: FeedAccountRow = {
  externalId: 'ext-acc',
  itemId: 'item-1',
  institution: 'Banco X',
  name: 'Conta',
  type: 'BANK',
  subtype: 'CHECKING_ACCOUNT',
  balanceCents: 1000,
  numberHint: '4821',
  cardStatus: null,
  holderType: null,
  holderKey: null,
}
const tx = (externalId: string, over: Partial<FeedTransactionRow> = {}): FeedTransactionRow => ({
  externalId,
  date: '2026-10-01',
  amountCents: -500,
  description: 'x',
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

describe('bank feed sync (Data API)', () => {
  beforeEach(async () => {
    anaScope = await seedAuthUser('ana')
    biaScope = await seedAuthUser('bia')
  })
  afterAll(async () => {
    await dropSeededUsers()
  })

  it('stays invisible to a signed-in user without a space grant', async () => {
    const other = await signUp('eve')
    await sync(anaScope, account, [tx('a')])
    const txns = await other.db.from('bank_transactions').select('id')
    expect(txns.data ?? []).toHaveLength(0)
    const feeds = await other.db.from('bank_feed_accounts').select('id')
    expect(feeds.data ?? []).toHaveLength(0)
  })

  it('names who the bank only identifies by document after another of theirs', async () => {
    const [maria, joao] = [`p:${'a'.repeat(64)}`, `p:${'b'.repeat(64)}`]
    const bare = tx('bare', { partyKey: maria, counterpartyDocument: '123.456.789-09' })
    const all = [
      bare,
      tx('named', { partyKey: maria, counterpartyName: 'Maria', date: '2026-09-01' }),
      tx('other', { partyKey: joao }),
      tx('nobody'),
    ]
    await sync(anaScope, account, all)
    // It stays once the named one is no longer read.
    await sync(anaScope, account, [bare])
    const found = await sql<{ externalId: string; counterpartyName: string | null }>`
      select external_id, counterparty_name, counterparty_document from bank_transactions
      where user_id = ${anaScope.userId}`
    expect(found).toMatchObject([
      { externalId: 'bare', counterpartyName: 'Maria', counterpartyDocument: '123.456.789-09' },
    ])
  })

  it('upserts by external id, removes what disappeared and keeps users apart', async () => {
    expect(await sync(anaScope, account, [tx('a'), tx('b')])).toEqual({
      upserted: 2,
      removed: 0,
    })
    await sync(biaScope, account, [tx('a')])

    const second = await sync(anaScope, { ...account, balanceCents: 7 }, [
      tx('a', { status: 'PENDING', amountCents: -600 }),
    ])
    expect(second).toEqual({ upserted: 1, removed: 1 })

    const anaRows = await sql<Txn>`
      select * from bank_transactions where user_id = ${anaScope.userId}`
    expect(anaRows.map((r) => [r.externalId, r.status, r.amountCents])).toEqual([
      ['a', 'PENDING', -600],
    ])
    const feeds = await sql<Feed>`
      select * from bank_feed_accounts
      where user_id = any(${[anaScope.userId, biaScope.userId]}::uuid[])`
    expect(feeds).toHaveLength(2)
    expect(feeds.find((f) => f.userId === anaScope.userId)?.balanceCents).toBe(7)
    expect(
      await sql`select 1 from bank_transactions where user_id = ${biaScope.userId}`,
    ).toHaveLength(1)

    expect(await sync(anaScope, account, [])).toEqual({
      upserted: 0,
      removed: 1,
    })
  })

  it('keeps spaces apart and refuses a space of another user', async () => {
    const [business] = await sql<{ id: string }>`
      insert into spaces (user_id, name, kind) values (${anaScope.userId}, 'Empresa', 'business')
      returning id`
    const work = { userId: anaScope.userId, spaceId: business!.id }
    await sync(anaScope, account, [tx('a')])
    await sync(work, account, [tx('a'), tx('b')])
    const rows = await sql<Txn>`
      select * from bank_transactions where user_id = ${anaScope.userId}`
    expect(rows.filter((r) => r.spaceId === anaScope.spaceId)).toHaveLength(1)
    expect(rows.filter((r) => r.spaceId === work.spaceId)).toHaveLength(2)
    const foreign = { userId: biaScope.userId, spaceId: anaScope.spaceId }
    await expect(sync(foreign, { ...account, externalId: 'new' }, [])).rejects.toThrow(/23503/)
    // Not even through the upsert of an account that space already has.
    await expect(sync(foreign, account, [])).rejects.toThrow(/returned nothing/)
  })

  it('never removes history older than the covered window', async () => {
    await sync(anaScope, account, [tx('old', { date: '2025-06-01' }), tx('new')])
    expect(await sync(anaScope, account, [])).toEqual({ upserted: 0, removed: 1 })
    const rows = await sql<Txn>`
      select * from bank_transactions where user_id = ${anaScope.userId}`
    expect(rows.map((r) => r.externalId)).toEqual(['old'])
  })

  it('keeps the mapping across syncs and only unmaps when the fluxi account goes', async () => {
    const ana = anaScope.userId
    await sync(anaScope, account, [tx('a')])
    const [bank] = await sql<{ id: string }>`
      insert into banks (user_id, space_id, name) values (${ana}, ${anaScope.spaceId}, 'B')
      returning id`
    const [mapped] = await sql<{ id: string }>`
      insert into accounts (user_id, space_id, bank_id, name, type)
      values (${ana}, ${anaScope.spaceId}, ${bank!.id}, 'C', 'checking') returning id`
    await sql`update bank_feed_accounts set account_id = ${mapped!.id} where user_id = ${ana}`

    await sync(anaScope, account, [tx('a')])
    const [kept] = await sql<Feed>`select * from bank_feed_accounts where user_id = ${ana}`
    expect(kept?.accountId).toBe(mapped!.id)

    await sql`delete from accounts where id = ${mapped!.id}`
    const [unmapped] = await sql<Feed>`select * from bank_feed_accounts where user_id = ${ana}`
    expect(unmapped).toMatchObject({ accountId: null, ...anaScope })
    expect(await sql`select 1 from bank_transactions where user_id = ${ana}`).toHaveLength(1)
  })
})
