// What one owns and owes, from the raw records to the tables the app reads,
// and the payment of a bill made by Pix, on the LOCAL stack.
import { sql } from '@/db/local-sql'
import { adminDb, signUp } from '@/db/test-clients'
import type { Scope } from '@/features/spaces/core/space'
import { beforeEach, describe, expect, it } from 'vitest'
import { materializeSpace } from './feed.write'

const TODAY = '2026-12-23'
let ana: Scope
let checking: string
let other: string
let card: string

async function created(query: Promise<{ id: string }[]>): Promise<string> {
  const [row] = await query
  if (row === undefined) throw new Error('not created')
  return row.id
}

const account = (name: string, type: string) =>
  created(sql<{ id: string }>`
    with b as (
      insert into banks (user_id, space_id, name)
      values (${ana.userId}, ${ana.spaceId}, ${`Banco ${name}`}) returning id
    )
    insert into accounts (user_id, space_id, bank_id, name, type, opening_balance_cents)
    select ${ana.userId}, ${ana.spaceId}, b.id, ${name}, ${type}::account_type, 0 from b
    returning id`)

const feed = (externalId: string, type: string, accountId: string, item = 'item-1') => sql`
  insert into bank_feed_accounts (user_id, space_id, source, external_id, item_id, institution,
    name, type, subtype, balance_cents, synced_at, account_id, mapping_source)
  values (${ana.userId}, ${ana.spaceId}, 'pluggy', ${externalId}, ${item}, 'MeuPluggy',
    ${externalId}, ${type}, ${type}, 0, now(), ${accountId}, 'manual')`

const raw = (kind: string, id: string, parent: string | null, payload: object) => sql`
  insert into private.bank_raw_records (user_id, source, kind, external_id, item_id, parent_id, payload)
  values (${ana.userId}, 'pluggy', ${kind}, ${id}, 'item-1', ${parent}, ${JSON.stringify(payload)}::jsonb)
  on conflict (user_id, source, kind, external_id) do update set payload = excluded.payload`

const DAY = '2026-12-22'

const bankTx = (feedId: string, id: string, cents: number, category: string) => sql`
  insert into bank_transactions (user_id, space_id, feed_account_id, external_id, date,
    amount_cents, description, status, category, synced_at)
  select f.user_id, f.space_id, f.id, ${id}, ${DAY}, ${cents}, ${id}, 'POSTED', ${category}, now()
  from bank_feed_accounts f where f.user_id = ${ana.userId} and f.external_id = ${feedId}`

const refresh = async () => {
  const { error } = await adminDb().rpc('bank_sync_refresh_assets', {
    p_user: ana.userId,
    p_space: ana.spaceId,
  })
  if (error) throw error
}
const investments = () => sql`select * from bank_investments where space_id = ${ana.spaceId}`
const loans = () => sql`select * from bank_loans where space_id = ${ana.spaceId}`

beforeEach(async () => {
  ana = (await signUp('ana')).scope
  checking = await account('Conta', 'checking')
  other = await account('Outra', 'checking')
  card = await account('Cartão', 'credit')
  await sql`insert into bank_feed_items (user_id, item_id, space_id, space_source, label)
    values (${ana.userId}, 'item-1', ${ana.spaceId}, 'manual', 'Banco Exemplo')`
  await feed('checking-1', 'BANK', checking)
  await feed('other-1', 'BANK', other, 'item-2')
  await feed('card-1', 'CREDIT', card)
})

describe('investments (Postgres)', () => {
  const cdb = (patch: object = {}) =>
    raw('investment', 'inv-1', null, {
      id: 'inv-1',
      name: 'CDB Exemplo',
      type: 'FIXED_INCOME',
      subtype: 'CDB',
      status: 'ACTIVE',
      balance: 1050,
      amountOriginal: 1000,
      rate: 100,
      rateType: 'CDI',
      date: '2026-12-20T00:00:00.000Z',
      dueDate: '2030-01-10T00:00:00.000Z',
      ...patch,
    })
  /** All ten units, bought or sold. */
  const trade = (id: string, type: string, date: string, amount: number) =>
    raw('investment_transaction', id, 'inv-1', { id, type, date, amount, quantity: 10 })

  it('reads what is invested, its yield and when it is due', async () => {
    await cdb()
    await trade('b', 'BUY', '2026-06-20', 1000)
    await refresh()
    expect(await investments()).toMatchObject([
      {
        institution: 'Banco Exemplo',
        balanceCents: 105000,
        investedCents: 100000,
        profitCents: 5000,
        averageCents: 100000,
        firstOn: '2026-06-20',
        dueOn: '2030-01-10',
      },
    ])
  })

  it('never shows the proxy connector as the bank', async () => {
    await sql`update bank_feed_items set label = 'MeuPluggy' where user_id = ${ana.userId}`
    await sql`update bank_feed_accounts set name = 'itau' where user_id = ${ana.userId}`
    await cdb()
    await refresh()
    expect(await investments()).toMatchObject([{ institution: 'Itaú' }])
  })

  it('takes for redeemed what was all sold, though the bank still says it is active', async () => {
    await cdb()
    await trade('b', 'BUY', '2026-06-20', 1000)
    await trade('s', 'SELL', '2026-09-20', 1030)
    await refresh()
    expect(await investments()).toMatchObject([
      { balanceCents: 0, profitCents: 3000, lastOn: '2026-09-20' },
    ])
  })

  it('finds each move on the account, though the bank redeems several as one', async () => {
    const move = (id: string, type: string, amounts: object, parent = 'inv-1') =>
      raw('investment_transaction', id, parent, {
        id,
        type,
        tradeDate: DAY,
        quantity: 5,
        ...amounts,
      })
    await cdb()
    await raw('investment', 'inv-2', null, { id: 'inv-2', name: 'CDB 2', balance: 10 })
    await move('b1', 'BUY', { amount: 1000 })
    await move('s1', 'SELL', { amount: 520, netAmount: 515 })
    await move('s2', 'SELL', { amount: 210, netAmount: 205 }, 'inv-2')
    // Two transactions fit it as well as each other.
    await move('b2', 'BUY', { amount: 30 }, 'inv-2')
    // The same amount, but no investment.
    await move('b3', 'BUY', { amount: 70 }, 'inv-2')
    await bankTx('checking-1', 'Aplicacao 1', -100000, 'Investments')
    await bankTx('checking-1', 'RESGATE CDB', 72000, 'Fixed income')
    await bankTx('checking-1', 'Aplicacao 2', -3000, 'Investments')
    await bankTx('checking-1', 'Aplicacao 3', -3000, 'Investments')
    await bankTx('checking-1', 'Padaria', -7000, 'Groceries')
    const moves = () => sql`
      select m.gross_cents, m.net_cents, m.redeemed, t.description
      from bank_investment_moves m left join bank_transactions t on t.id = m.bank_transaction_id
      where m.space_id = ${ana.spaceId} order by m.gross_cents desc`
    const expected = [
      { grossCents: 100000, netCents: 100000, redeemed: false, description: 'Aplicacao 1' },
      { grossCents: 52000, netCents: 51500, redeemed: true, description: 'RESGATE CDB' },
      { grossCents: 21000, netCents: 20500, redeemed: true, description: 'RESGATE CDB' },
      { grossCents: 7000, netCents: 7000, redeemed: false, description: null },
      { grossCents: 3000, netCents: 3000, redeemed: false, description: null },
    ]
    await refresh()
    expect(await moves()).toEqual(expected)
    // And again: rebuilt, never doubled.
    await refresh()
    expect(await moves()).toEqual(expected)
  })

  it('keeps the goal the user gave it, and drops what the bank no longer lists', async () => {
    await cdb()
    await refresh()
    const [goal] = await sql<{ id: string }>`
      insert into goals (user_id, space_id, name, kind, budget_group, start_month)
      values (${ana.userId}, ${ana.spaceId}, 'Reserva', 'emergency', 'investment', '2026-12-01')
      returning id`
    await sql`update bank_investments set goal_id = ${goal?.id ?? null} where space_id = ${ana.spaceId}`
    await cdb({ balance: 1060 })
    await refresh()
    expect(await investments()).toMatchObject([{ balanceCents: 106000, goalId: goal?.id }])
    await sql`update private.bank_raw_records set seen_at = now() - interval '9 days'
      where user_id = ${ana.userId} and kind = 'investment'`
    await refresh()
    expect(await investments()).toEqual([])
  })
})

describe('loans and card limits (Postgres)', () => {
  const loan = (patch: object = {}) =>
    raw('loan', 'loan-1', null, {
      id: 'loan-1',
      productName: 'Crédito pessoal',
      type: 'CREDITO_PESSOAL',
      contractAmount: 1000,
      nextInstallmentAmount: 100,
      CET: 0.5,
      contractDate: '2026-01-10',
      dueDate: '2099-03-10',
      payments: {
        contractOutstandingBalance: 800,
        releases: [{ paidAmount: 100.5 }, { paidAmount: 100 }, { paidAmount: null }],
      },
      installments: { totalNumberOfInstallments: 12, paidInstallments: 4, pastDueInstallments: 0 },
      ...patch,
    })

  it('ends the installment of a loan with it', async () => {
    const plan = (cents: number) => sql`
      insert into entries (user_id, space_id, kind, description, amount_cents, account_id,
        start_month, day, recurrence)
      values (${ana.userId}, ${ana.spaceId}, 'expense', 'Parcela', ${cents}, ${checking},
        '2026-12-01', 10, 'monthly')`
    await plan(-10000)
    await plan(-7000)
    await loan()
    await refresh()
    expect(await loans()).toMatchObject([
      {
        contractCents: 100000,
        paidCents: 20050,
        remainingCents: 80000,
        installmentsPaid: 4,
        settled: false,
        payroll: false,
      },
    ])
    expect(
      await sql`select amount_cents, end_month from entries where space_id = ${ana.spaceId}
        order by amount_cents`,
    ).toEqual([
      { amountCents: -10000, endMonth: '2099-03-01' },
      { amountCents: -7000, endMonth: null },
    ])
  })

  it('tells a payroll loan and a settled one', async () => {
    await loan({ cnpjConsignee: '00000000000000', payments: { contractOutstandingBalance: 0 } })
    await refresh()
    expect(await loans()).toMatchObject([
      { payroll: true, settled: true, remainingCents: 0, paidCents: null },
    ])
  })

  it('reads the limit of the card', async () => {
    await raw('account', 'card-1', null, {
      id: 'card-1',
      creditData: { creditLimit: 5000, availableCreditLimit: 1200.5 },
    })
    await refresh()
    expect(
      await sql`select credit_limit_cents, available_limit_cents from bank_feed_accounts
        where space_id = ${ana.spaceId} and external_id = 'card-1'`,
    ).toEqual([{ creditLimitCents: 500000, availableLimitCents: 120050 }])
  })
})

describe('the payment of a card bill (Postgres)', () => {
  const entries = () => sql<{ kind: string }>`
    select kind, amount_cents, account_id, to_account_id, category_id from entries
    where space_id = ${ana.spaceId} order by kind, account_id`
  const paidOnBill = () =>
    raw('bill', 'bill-1', 'card-1', {
      id: 'bill-1',
      payments: [{ paymentDate: '2026-12-22T00:00:00.000Z', amount: 100 }],
    })

  it('is one transfer when paid by Pix from another bank, even after both were singles', async () => {
    await bankTx('other-1', 'pix-out', -10000, 'Transfer - PIX')
    await bankTx('card-1', 'pix-in', 10000, 'Transfer - PIX')
    await materializeSpace(adminDb(), ana, TODAY)
    expect((await entries()).map((e) => e.kind).sort()).toEqual(['expense', 'income'])
    await paidOnBill()
    expect(await materializeSpace(adminDb(), ana, TODAY)).toMatchObject({ transfers: 1 })
    const transfer = { kind: 'transfer', amountCents: -10000, accountId: other, toAccountId: card }
    expect(await entries()).toMatchObject([transfer])
    // And stays one.
    expect(await materializeSpace(adminDb(), ana, TODAY)).toMatchObject({ transfers: 0, split: 0 })
    expect(await entries()).toMatchObject([transfer])
  })

  it('is not the transfer that only brought the money to pay it', async () => {
    const PAYMENT = 'Credit card payment'
    const OWN = 'Same person transfer'
    await bankTx('other-1', 'own-out', -10000, OWN)
    await bankTx('card-1', 'bill-in', 10000, PAYMENT)
    await materializeSpace(adminDb(), ana, TODAY)
    expect(await entries()).toMatchObject([
      { kind: 'transfer', accountId: other, toAccountId: card },
    ])
    await bankTx('checking-1', 'own-in', 10000, OWN)
    await bankTx('checking-1', 'bill-out', -10000, PAYMENT)
    await materializeSpace(adminDb(), ana, TODAY)
    await materializeSpace(adminDb(), ana, TODAY)
    const found = await entries()
    expect(found).toHaveLength(2)
    expect(found).toContainEqual(
      expect.objectContaining({ kind: 'transfer', accountId: checking, toAccountId: card }),
    )
    expect(found).toContainEqual(
      expect.objectContaining({ kind: 'transfer', accountId: other, toAccountId: checking }),
    )
  })
})
