import { dropSeededUsers, seedAuthUser, sql } from '@/db/local-sql'
import { adminDb } from '@/db/test-clients'
import type { FeedAccountRow, FeedTransactionRow } from '@/features/bank-feed/core/feed'
import {
  feedAccountShortLabel,
  INSTITUTION_SAMPLES,
  institutionOf,
} from '@/features/bank-feed/core/institution'
import type { Scope } from '@/features/spaces/core/space'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { materializeSpace, syncFeedAccount } from './feed.write'

const TODAY = '2026-11-25'

type AccountRow = { id: string; bankId: string; name: string; type: string }
type FeedRow = { accountId: string | null; mappingSource: string | null }

let ana: Scope
let bia: Scope
let work: Scope

const feedAcc = (over: Partial<FeedAccountRow>): FeedAccountRow => ({
  externalId: 'acc',
  itemId: 'item-itau',
  institution: 'MeuPluggy',
  name: 'itau',
  type: 'BANK',
  subtype: 'CHECKING_ACCOUNT',
  balanceCents: 0,
  numberHint: null,
  cardStatus: null,
  holderType: null,
  holderKey: null,
  ...over,
})

const tx = (externalId: string, amountCents = -5000): FeedTransactionRow => ({
  externalId,
  date: '2026-11-10',
  amountCents,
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
})

const feed = (scope: Scope, acc: FeedAccountRow, rows: FeedTransactionRow[] = []) =>
  syncFeedAccount(adminDb(), scope, {
    source: 'pluggy',
    account: acc,
    transactions: rows,
    coveredFrom: '2026-01-01',
  })

const materialize = (scope: Scope = ana) => materializeSpace(adminDb(), scope, TODAY)

async function account(scope: Scope, bankName: string, name: string, type: 'checking' | 'credit') {
  const [bank] = await sql<{ id: string }>`
    insert into banks (user_id, space_id, name) values (${scope.userId}, ${scope.spaceId}, ${bankName})
    returning id`
  const [row] = await sql<AccountRow>`
    insert into accounts (user_id, space_id, bank_id, name, type)
    values (${scope.userId}, ${scope.spaceId}, ${bank!.id}, ${name}, ${type}) returning *`
  return row!
}

const feedOf = async (scope: Scope, externalId: string) => {
  const [row] = await sql<FeedRow>`
    select * from bank_feed_accounts where space_id = ${scope.spaceId} and external_id = ${externalId}`
  return row!
}

const accountsOf = (scope: Scope) =>
  sql<{ id: string; name: string; type: string; bank: string }>`
    select a.id, a.name, a.type, b.name as bank
    from accounts a join banks b on b.id = a.bank_id
    where a.space_id = ${scope.spaceId}
    order by b.name, a.name`

beforeEach(async () => {
  ana = await seedAuthUser('ana')
  bia = await seedAuthUser('bia')
  const [space] = await sql<{ id: string }>`
    insert into spaces (user_id, name, kind) values (${ana.userId}, 'Empresa', 'business')
    returning id`
  work = { userId: ana.userId, spaceId: space!.id }
})

afterAll(async () => {
  await dropSeededUsers()
})

describe('institution rules (SQL = TS)', () => {
  it('derives the same institution and account names in both', async () => {
    for (const sample of INSTITUTION_SAMPLES) {
      const holders = sample.holders ?? []
      const institution = institutionOf(sample.names, holders)
      const names = sample.names
      const types = holders
      const rows = await sql<{ institution: string; label: string }>`
        select private.feed_holder_institution(${names}::text[], ${types}::text[]) as institution,
          private.feed_account_short_label(${institution}, ${sample.feed.name},
            ${sample.feed.type}, ${sample.feed.subtype}) as label`
      expect(rows[0]).toEqual({
        institution,
        label: feedAccountShortLabel(institution, sample.feed),
      })
    }
  })
})

describe('auto-link (Postgres)', () => {
  it('links to the only matching account of the institution, by type', async () => {
    const checking = await account(ana, 'Itaú', 'Account', 'checking')
    const [card] = await sql<AccountRow>`
      insert into accounts (user_id, space_id, bank_id, name, type)
      values (${ana.userId}, ${ana.spaceId}, ${checking.bankId}, 'Final 9148', 'credit') returning *`
    // Same names elsewhere: another space of Ana and another user.
    await account(work, 'Itaú', 'Account', 'checking')
    await account(bia, 'itau', 'Account', 'checking')

    await feed(ana, feedAcc({ externalId: 'chk', name: 'itau' }), [tx('t1'), tx('t2', 9000)])
    await feed(
      ana,
      feedAcc({
        externalId: 'card',
        name: 'Itaú Click Múltiplo MC Plat',
        type: 'CREDIT',
        subtype: 'CREDIT_CARD',
        balanceCents: 30000,
      }),
    )
    expect(await materialize()).toMatchObject({ linked: 2, created: 2 })
    expect(await feedOf(ana, 'chk')).toMatchObject({
      accountId: checking.id,
      mappingSource: 'auto',
    })
    // A card with only a balance (no transaction yet) has movement too.
    expect(await feedOf(ana, 'card')).toMatchObject({ accountId: card!.id, mappingSource: 'auto' })
    expect(await accountsOf(ana)).toHaveLength(2)
    const ledger = await sql<{ accountId: string }>`
      select account_id from entries where space_id = ${ana.spaceId}`
    expect(ledger.every((e) => e.accountId === checking.id)).toBe(true)

    // Idempotent: nothing more to link, nothing created.
    expect(await materialize()).toMatchObject({ linked: 0, created: 0 })
    expect(await accountsOf(ana)).toHaveLength(2)
  })

  it('creates bank and account when none or several match; skips accounts without movement', async () => {
    await feed(work, feedAcc({ externalId: 'emp', itemId: 'item-btg', name: 'BTG Empresas' }), [
      tx('t1'),
    ])
    await feed(work, feedAcc({ externalId: 'emp2', itemId: 'item-btg', name: 'BTG Empresas' }))
    await feed(work, feedAcc({ externalId: 'inv', itemId: 'item-btg', name: 'BTG Investimentos' }))
    // The personal space's "BTG Empresas" account is not a candidate in Empresa.
    await account(ana, 'BTG Empresas', 'Account', 'checking')

    expect(await materialize(work)).toMatchObject({ linked: 1, created: 1 })
    expect(await accountsOf(work)).toEqual([
      expect.objectContaining({ bank: 'BTG Empresas', name: 'Conta corrente', type: 'checking' }),
    ])
    expect(await feedOf(work, 'emp2')).toMatchObject({ accountId: null, mappingSource: null })
    expect(await feedOf(work, 'inv')).toMatchObject({ accountId: null, mappingSource: null })

    // Ambiguous: two checking accounts in bank "BTG" → a new one in that bank.
    await account(ana, 'BTG', 'A', 'checking')
    const [btg] = await sql<{ id: string }>`
      select id from banks where space_id = ${ana.spaceId} and name = 'BTG'`
    await sql`
      insert into accounts (user_id, space_id, bank_id, name, type)
      values (${ana.userId}, ${ana.spaceId}, ${btg!.id}, 'B', 'checking')`
    await feed(ana, feedAcc({ externalId: 'bank', itemId: 'item-p', name: 'BTG Banking' }), [
      tx('p1'),
    ])
    expect(await materialize()).toMatchObject({ linked: 1 })
    const linked = await feedOf(ana, 'bank')
    const [created] = await sql<AccountRow>`select * from accounts where id = ${linked.accountId}`
    expect(created).toMatchObject({ bankId: btg!.id, name: 'Conta corrente', type: 'checking' })
    expect(await sql`select 1 from banks where space_id = ${ana.spaceId}`).toHaveLength(2)
  })

  it('links the main account of a connection where nothing moved, unless the user decided', async () => {
    const quiet = { itemId: 'item-nu', name: 'Nubank' }
    await feed(
      work,
      feedAcc({ ...quiet, externalId: 'card', type: 'CREDIT', subtype: 'CREDIT_CARD' }),
    )
    await feed(work, feedAcc({ ...quiet, externalId: 'main', holderType: 'company' }))
    expect(await materialize(work)).toMatchObject({ linked: 1, created: 0 })
    expect((await feedOf(work, 'main')).accountId).not.toBeNull()
    expect((await feedOf(work, 'card')).accountId).toBeNull()
    expect(await materialize(work)).toMatchObject({ linked: 0 })
    expect(await accountsOf(work)).toHaveLength(1)

    await feed(ana, feedAcc({ externalId: 'no', itemId: 'item-no' }))
    await sql`update bank_feed_accounts set mapping_source = 'manual' where external_id = 'no'`
    expect(await materialize()).toMatchObject({ linked: 0 })
  })

  it('never touches a manual choice, an archived or an already mapped account', async () => {
    const taken = await account(ana, 'Nubank', 'Conta', 'checking')
    await sql`update accounts set archived_at = now() where id = ${taken.id}`
    await feed(
      ana,
      feedAcc({
        externalId: 'nu',
        itemId: 'item-nu',
        name: 'Nu Pagamentos S.A. - Instituição de Pagamento (Conta Pré-paga)',
        balanceCents: 1000,
      }),
    )
    await feed(ana, feedAcc({ externalId: 'kept', itemId: 'item-x', name: 'itau' }), [tx('k1')])
    await sql`update bank_feed_accounts set mapping_source = 'manual' where external_id = 'kept'`

    expect(await materialize()).toMatchObject({ linked: 1, created: 0 })
    expect(await feedOf(ana, 'kept')).toMatchObject({ accountId: null, mappingSource: 'manual' })
    const nu = await feedOf(ana, 'nu')
    expect(nu.accountId).not.toBe(taken.id)
    expect(await accountsOf(ana)).toEqual(
      expect.arrayContaining([expect.objectContaining({ bank: 'Nubank', name: 'Conta' })]),
    )
    // The active "Nubank" bank is reused; only the archived account is skipped.
    expect(
      (await sql<{ name: string }>`select name from banks where space_id = ${ana.spaceId}`).map(
        (b) => b.name,
      ),
    ).toEqual(['Nubank'])
  })
})
