import { dropSeededUsers, localSql, seedAuthUser, sql } from '@/db/local-sql'
import { adminDb } from '@/db/test-clients'
import type { FeedAccountRow, FeedTransactionRow } from '@/features/bank-feed/core/feed'
import { TRANSFER_SIGNAL_EXAMPLES } from '@/features/bank-feed/core/transfer'
import { descriptionKey } from '@/features/ledger/core/similar'
import type { Scope } from '@/features/spaces/core/space'
import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { materializeSpace, syncFeedAccount } from './feed.write'

const TODAY = '2026-11-25'

type EntryRow = {
  id: string
  kind: string
  description: string
  amountCents: number
  accountId: string
  toAccountId: string | null
  categoryId: string | null
  budgetGroup: string | null
}
type LinkRow = { entryId: string | null; bankTransactionId: string | null }

type RuleSeed = {
  pattern?: string
  merchantKey?: string
  minCents: number
  maxCents: number
  categoryId: string
  budgetGroup?: string
  /** Seconds after now: a later rule is newer. */
  newerBy?: number
}

/** Inserts categorization rules of `scope` as the owner. */
async function insertRules(scope: Scope, rules: RuleSeed[]): Promise<void> {
  for (const r of rules) {
    await sql`
      insert into categorization_rules
        (user_id, space_id, pattern, merchant_key, min_cents, max_cents, category_id,
         budget_group, created_at)
      values (${scope.userId}, ${scope.spaceId}, ${r.pattern ?? null}, ${r.merchantKey ?? null},
        ${r.minCents}, ${r.maxCents}, ${r.categoryId}, ${r.budgetGroup ?? null},
        now() + make_interval(secs => ${r.newerBy ?? 0}))`
  }
}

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
  numberHint: '4821',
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
  balanceCents: 30000,
  numberHint: '1234',
  cardStatus: null,
  holderType: null,
  holderKey: null,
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

async function feed(scope: Scope, acc: FeedAccountRow, rows: FeedTransactionRow[]) {
  await syncFeedAccount(adminDb(), scope, {
    source: 'pluggy',
    account: acc,
    transactions: rows,
    coveredFrom: '2026-01-01',
  })
  await sql`
    update bank_feed_accounts set mapping_source = 'manual'
    where space_id = ${scope.spaceId} and mapping_source is null`
}

async function map(scope: Scope, externalId: string, accountId: string) {
  await sql`
    update bank_feed_accounts set account_id = ${accountId}, mapping_source = 'manual'
    where space_id = ${scope.spaceId} and external_id = ${externalId}`
}

const materialize = (scope: Scope = ana) => materializeSpace(adminDb(), scope, TODAY)

const entriesOf = (scope: Scope) =>
  sql<EntryRow>`select * from entries where space_id = ${scope.spaceId} order by description`

async function categoryId(scope: Scope, name: string): Promise<string> {
  const [row] = await sql<{ id: string }>`
    insert into categories (user_id, space_id, name, group_name)
    values (${scope.userId}, ${scope.spaceId}, ${name}, 'Teste') returning id`
  if (row === undefined) throw new Error('category not created')
  return row.id
}

beforeEach(async () => {
  ana = await seedAuthUser('ana')
  const [bank] = await sql<{ id: string }>`
    insert into banks (user_id, space_id, name) values (${ana.userId}, ${ana.spaceId}, 'BTG') returning id`
  if (bank === undefined) throw new Error('bank not created')
  const [checking, card] = await sql<{ id: string }>`
    insert into accounts (user_id, space_id, bank_id, name, type, opening_balance_cents)
    values (${ana.userId}, ${ana.spaceId}, ${bank.id}, 'Conta', 'checking', 0),
      (${ana.userId}, ${ana.spaceId}, ${bank.id}, 'Cartão', 'credit', 0)
    returning id`
  if (checking === undefined || card === undefined) throw new Error('accounts not created')
  checkingId = checking.id
  cardId = card.id
})

afterAll(async () => {
  await dropSeededUsers()
})

describe('transfer signal (SQL = TS)', () => {
  it('agrees with isTransferPair on the production combinations', async () => {
    for (const { a, b, pair } of TRANSFER_SIGNAL_EXAMPLES) {
      const rows = await sql<{ pair: boolean }>`
        select private.feed_transfer_pair(${a.category}, ${a.operationType}, ${b.category},
          ${b.operationType}) as pair`
      expect(rows[0]?.pair).toBe(pair)
    }
  })

  it('agrees with descriptionKey', async () => {
    for (const raw of ['ATM VENEZA 0412', 'Padaria SÃO João*22/11', '  pix-123 ', 'Ação', '']) {
      const rows = await sql<{ key: string }>`select private.description_key(${raw}) as key`
      expect(rows[0]?.key).toBe(descriptionKey(raw))
    }
  })
})

/** One statement of a migration, found by its first line. */
/**
 * The statement of migration `name` (`supabase/migrations/<version>_<name>.sql`)
 * that starts with `startsWith`: up to the end of its dollar-quoted body, or
 * to its first `;` when it has none.
 */
function migrationStatement(name: string, startsWith: string): string {
  const dir = 'supabase/migrations'
  const file = readdirSync(dir).find((f) => f.endsWith(`_${name}`))
  if (file === undefined) throw new Error(`migration ${name} not found`)
  const text = readFileSync(`${dir}/${file}`, 'utf8')
  const start = text.indexOf(startsWith)
  if (start < 0) throw new Error(`${startsWith} not in ${file}`)
  const rest = text.slice(start)
  const quote = /\$[a-z_]*\$/.exec(rest)
  const semicolon = rest.indexOf(';')
  if (quote === null || quote.index > semicolon) return rest.slice(0, semicolon + 1)
  const close = rest.indexOf(quote[0], quote.index + quote[0].length)
  return rest.slice(0, rest.indexOf(';', close) + 1)
}

describe('merchant is extra information (Postgres)', () => {
  const generic = 'Compra no débito autorizada'

  it('keeps the bank description and categorizes by merchant first', async () => {
    const bakery = await categoryId(ana, 'Padaria')
    const market = await categoryId(ana, 'Mercado')
    await insertRules(ana, [
      { merchantKey: 'padaria pao', minCents: 0, maxCents: 10000, categoryId: bakery },
      {
        pattern: descriptionKey(generic),
        minCents: 0,
        maxCents: 10000,
        categoryId: market,
        newerBy: 1,
      },
    ])
    await feed(ana, checkingFeed, [
      tx('a', { description: generic, merchantName: 'Padaria Pão' }),
      tx('b', { description: generic }),
      tx('c', { description: 'UBER *TRIP', merchantName: 'Uber' }),
    ])
    await map(ana, 'acc-checking', checkingId)
    expect(await materialize()).toMatchObject({ created: 3, named: 0, categorized: 2 })
    const rows = await entriesOf(ana)
    expect(rows.map((e) => e.description).sort()).toEqual([generic, generic, 'UBER *TRIP'])
    const links = await sql<LinkRow>`select * from bank_entry_links where space_id = ${ana.spaceId}`
    const entryOf = async (externalId: string) => {
      const found = await sql<{ id: string }>`
        select id from bank_transactions
        where space_id = ${ana.spaceId} and external_id = ${externalId}`
      const link = links.find((l) => l.bankTransactionId === found[0]?.id)
      return rows.find((e) => e.id === link?.entryId)
    }
    // Merchant rule beats the newer description rule; no merchant → description.
    expect((await entryOf('a'))?.categoryId).toBe(bakery)
    expect((await entryOf('b'))?.categoryId).toBe(market)
    expect((await entryOf('c'))?.categoryId).toBeNull()
  })

  it("keeps a transfer's counterparty name and updates it on the next sync", async () => {
    await feed(ana, checkingFeed, [tx('pix', { description: 'Pix enviado' })])
    await map(ana, 'acc-checking', checkingId)
    await materialize()
    const info = () => sql<{ counterpartyName: string | null; merchantName: string | null }>`
      select counterparty_name, merchant_name from entry_bank_info where space_id = ${ana.spaceId}`
    expect(await info()).toEqual([{ counterpartyName: null, merchantName: null }])
    // A later sync that brings the name (as the backfill does) fills it in.
    await feed(ana, checkingFeed, [
      tx('pix', { description: 'Pix enviado', counterpartyName: 'Maria da Silva' }),
    ])
    expect(await info()).toEqual([{ counterpartyName: 'Maria da Silva', merchantName: null }])
  })

  it('rejects a rule with both keys or none', async () => {
    const bakery = await categoryId(ana, 'Padaria')
    const base = { minCents: 0, maxCents: 1, categoryId: bakery }
    await expect(insertRules(ana, [{ ...base, pattern: 'a', merchantKey: 'b' }])).rejects.toThrow()
    await expect(insertRules(ana, [base])).rejects.toThrow()
  })

  it('migration 0027 reverts only the entries 0025 renamed', async () => {
    await feed(ana, checkingFeed, [
      tx('renamed', { description: generic, merchantName: 'Padaria Pão' }),
      tx('edited', { description: generic, merchantName: 'Padaria Pão' }),
      tx('specific', { description: 'PADARIA PAO 22', merchantName: 'Padaria Pão' }),
      tx('plain', { description: generic }),
    ])
    await map(ana, 'acc-checking', checkingId)
    await materialize()
    const ids = await sql<{ externalId: string; entryId: string }>`
      select t.external_id, l.entry_id from bank_entry_links l
      join bank_transactions t on t.id = l.bank_transaction_id`
    const id = (externalId: string) => ids.find((r) => r.externalId === externalId)?.entryId ?? ''
    const rename = (externalId: string, description: string) =>
      sql`update entries set description = ${description} where id = ${id(externalId)}`
    // As 0025 left them: renamed after the merchant, or edited by the user.
    await rename('renamed', 'Padaria Pão')
    await rename('edited', 'Pão da esquina')
    await rename('specific', 'Padaria Pão')

    const generic0025 = migrationStatement(
      'feed_merchant.sql',
      'CREATE OR REPLACE FUNCTION private.feed_generic_description',
    )
    const revert = migrationStatement('merchant_as_info.sql', 'UPDATE public.entries e SET')
    // Run 0027's revert over 0025's state, then roll back (the database is
    // already past both). The space id is a generated uuid, safe to inline.
    const after = await localSql<{ id: string; description: string }>(
      `begin;
      ${generic0025}
      ${revert}
      select id, description from public.entries where space_id = '${ana.spaceId}';
      rollback;`,
    )
    const of = (externalId: string) => after.find((e) => e.id === id(externalId))?.description
    expect(of('renamed')).toBe(generic)
    expect(of('edited')).toBe('Pão da esquina')
    // The bank's text was specific: 0025 never renamed it, so it is the user's.
    expect(of('specific')).toBe('Padaria Pão')
    expect(of('plain')).toBe(generic)
  })
})

describe('transfers only from the bank signal (Postgres)', () => {
  it('never pairs by amount alone', async () => {
    await feed(ana, checkingFeed, [
      tx('pix', { amountCents: -4200, category: 'Transfers', operationType: 'PIX' }),
    ])
    await feed(ana, cardFeed, [
      tx('atm', { amountCents: 4200, category: 'Shopping', operationType: 'CARTAO' }),
    ])
    await map(ana, 'acc-checking', checkingId)
    await map(ana, 'acc-card', cardId)
    expect(await materialize()).toMatchObject({ transfers: 0, created: 2 })
    expect((await entriesOf(ana)).map((e) => e.kind)).toEqual(['income', 'expense'])
  })

  it('pairs a bank slip paying the card bill', async () => {
    await feed(ana, checkingFeed, [
      tx('slip', {
        amountCents: -30000,
        category: 'Transfer - Bank Slip',
        operationType: 'BOLETO',
      }),
    ])
    await feed(ana, cardFeed, [
      tx('bill', {
        amountCents: 30000,
        category: 'Credit card payment',
        operationType: 'PAGAMENTO_FATURA',
      }),
    ])
    await map(ana, 'acc-checking', checkingId)
    await map(ana, 'acc-card', cardId)
    expect(await materialize()).toMatchObject({ transfers: 1, created: 0 })
  })

  it('splits a transfer that lost its signal back into singles, idempotently', async () => {
    await feed(ana, checkingFeed, [
      tx('out', { amountCents: -4200, category: 'Same person transfer', operationType: 'PIX' }),
    ])
    await feed(ana, cardFeed, [
      tx('in', { amountCents: 4200, category: 'Same person transfer', operationType: 'PIX' }),
    ])
    await map(ana, 'acc-checking', checkingId)
    await map(ana, 'acc-card', cardId)
    expect(await materialize()).toMatchObject({ transfers: 1 })
    const [transfer] = await entriesOf(ana)
    if (transfer === undefined) throw new Error('no transfer')
    await sql`update entries set description = 'Minha' where id = ${transfer.id}`

    // As production had it: the pair was matched by value, the signal is not there.
    await feed(ana, checkingFeed, [
      tx('out', { amountCents: -4200, category: 'Shopping', operationType: 'CARTAO' }),
    ])
    await feed(ana, cardFeed, [
      tx('in', { amountCents: 4200, category: 'Transfers', operationType: 'PIX' }),
    ])
    expect(await materialize()).toMatchObject({ split: 1, created: 1, transfers: 0 })
    const rows = await entriesOf(ana)
    expect(rows.map((e) => [e.description, e.kind, e.amountCents, e.toAccountId])).toEqual([
      ['Banco in', 'income', 4200, null],
      ['Minha', 'expense', -4200, null],
    ])
    expect(rows.find((e) => e.kind === 'expense')?.id).toBe(transfer.id)
    expect(rows.find((e) => e.kind === 'expense')?.accountId).toBe(checkingId)
    const links = await sql<LinkRow>`select * from bank_entry_links where space_id = ${ana.spaceId}`
    expect(new Set(links.map((l) => l.entryId)).size).toBe(2)

    expect(await materialize()).toMatchObject({ split: 0, created: 0, transfers: 0, updated: 0 })
  })
})

describe('categorization rules (Postgres)', () => {
  it('classifies only new or unclassified bank entries in range, newest rule first', async () => {
    const bakery = await categoryId(ana, 'Padaria')
    const market = await categoryId(ana, 'Mercado')
    await insertRules(ana, [
      { pattern: 'atm veneza', minCents: 500, maxCents: 2000, categoryId: market },
      {
        pattern: 'atm veneza',
        minCents: 500,
        maxCents: 2000,
        categoryId: bakery,
        budgetGroup: 'essential',
        newerBy: 1,
      },
    ])
    await feed(ana, checkingFeed, [
      tx('a', { description: 'ATM VENEZA 01', amountCents: -1200 }),
      tx('b', { description: 'Atm Veneza 02', amountCents: -35000 }),
      tx('c', { description: 'ATM VENEZA 03', amountCents: -900 }),
      tx('d', { description: 'Outra coisa', amountCents: -1000 }),
    ])
    await map(ana, 'acc-checking', checkingId)
    expect(await materialize()).toMatchObject({ created: 4, categorized: 2 })
    const rows = await entriesOf(ana)
    const of = (d: string) => rows.find((e) => e.description === d)
    expect(of('ATM VENEZA 01')).toMatchObject({ categoryId: bakery, budgetGroup: 'essential' })
    expect(of('Atm Veneza 02')).toMatchObject({ categoryId: null, budgetGroup: null })
    expect(of('Outra coisa')).toMatchObject({ categoryId: null, budgetGroup: null })

    // Never overwrites the user.
    const c = of('ATM VENEZA 03')
    if (c === undefined) throw new Error('missing')
    await sql`update entries set category_id = ${market}, budget_group = null where id = ${c.id}`
    await feed(ana, checkingFeed, [
      tx('a', { description: 'ATM VENEZA 01', amountCents: -1200 }),
      tx('b', { description: 'Atm Veneza 02', amountCents: -35000 }),
      tx('c', { description: 'ATM VENEZA 03', amountCents: -900 }),
      tx('d', { description: 'Outra coisa', amountCents: -1000 }),
      tx('e', { description: 'ATM VENEZA 99', amountCents: -1500, date: '2026-11-20' }),
    ])
    expect(await materialize()).toMatchObject({ created: 1, categorized: 1 })
    const after = await entriesOf(ana)
    expect(after.find((e) => e.id === c.id)).toMatchObject({
      categoryId: market,
      budgetGroup: null,
    })
    expect(after.find((e) => e.description === 'ATM VENEZA 99')).toMatchObject({
      categoryId: bakery,
      budgetGroup: 'essential',
    })
  })

  it('keeps rules inside their space', async () => {
    const bia = await seedAuthUser('bia')
    const biaCategory = await categoryId(bia, 'Padaria')
    await expect(
      insertRules(ana, [{ pattern: 'x', minCents: 0, maxCents: 1, categoryId: biaCategory }]),
    ).rejects.toThrow()
  })
})
