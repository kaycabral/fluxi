import { sql } from '@/db/local-sql'
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import type { FeedAccountRow, FeedTransactionRow } from '@/features/bank-feed/core/feed'
import { beforeEach, describe, expect, it } from 'vitest'
import { materializeSpace, syncFeedAccount } from './feed.write'

const TODAY = '2026-12-12'

const account: FeedAccountRow = {
  externalId: 'acc-btg',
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

/** A Pix refund SENT that the source reports as received (+11,83). */
const refund: FeedTransactionRow = {
  externalId: 'pix-refund',
  date: '2026-12-03',
  amountCents: 1183,
  description: 'Pix',
  status: 'POSTED',
  category: 'Transfer - PIX',
  operationType: 'PIX',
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
}

let ana: TestUser

async function sync() {
  await syncFeedAccount(adminDb(), ana.scope, {
    source: 'pluggy',
    account,
    transactions: [refund],
    coveredFrom: '2026-01-01',
  })
  await materializeSpace(adminDb(), ana.scope, TODAY)
}

const entryOf = async () => {
  const [row] = await sql<{ id: string; kind: string; amountCents: number }>`
    select id, kind, amount_cents from entries where space_id = ${ana.scope.spaceId}`
  if (row === undefined) throw new Error('no entry')
  return row
}
const feedRow = async () => {
  const [row] = await sql<{ amountCents: number; signFlipped: boolean }>`
    select amount_cents, sign_flipped from bank_transactions where space_id = ${ana.scope.spaceId}`
  return row
}

beforeEach(async () => {
  ana = await signUp('ana')
  const [bank] = await sql<{ id: string }>`
    insert into banks (user_id, space_id, name)
    values (${ana.id}, ${ana.scope.spaceId}, 'BTG') returning id`
  const [acc] = await sql<{ id: string }>`
    insert into accounts (user_id, space_id, bank_id, name, type, opening_balance_cents)
    values (${ana.id}, ${ana.scope.spaceId}, ${bank?.id ?? ''}, 'Conta', 'checking', 0)
    returning id`
  await syncFeedAccount(adminDb(), ana.scope, {
    source: 'pluggy',
    account,
    transactions: [],
    coveredFrom: '2026-01-01',
  })
  await sql`
    update bank_feed_accounts set account_id = ${acc?.id ?? ''}, mapping_source = 'manual'
    where space_id = ${ana.scope.spaceId}`
})

describe('flip_bank_entry_sign (Postgres)', () => {
  it('flips a bank entry, keeps it through later syncs and toggles back', async () => {
    await sync()
    const before = await entryOf()
    expect(before).toMatchObject({ kind: 'income', amountCents: 1183 })

    const flipped = await ana.db.rpc('flip_bank_entry_sign', {
      p_entry_id: before.id,
      p_today: TODAY,
    })
    expect(flipped.data).toBe('ok')
    expect(await entryOf()).toMatchObject({ id: before.id, kind: 'expense', amountCents: -1183 })
    expect(await feedRow()).toEqual({ amountCents: -1183, signFlipped: true })

    // The source keeps sending +11,83: the flip holds.
    await sync()
    expect(await entryOf()).toMatchObject({ id: before.id, kind: 'expense', amountCents: -1183 })
    expect(await feedRow()).toEqual({ amountCents: -1183, signFlipped: true })

    await ana.db.rpc('flip_bank_entry_sign', { p_entry_id: before.id, p_today: TODAY })
    await sync()
    expect(await entryOf()).toMatchObject({ kind: 'income', amountCents: 1183 })
    expect(await feedRow()).toEqual({ amountCents: 1183, signFlipped: false })
  })

  it("refuses another user's entry", async () => {
    await sync()
    const { id } = await entryOf()
    const bia = await signUp('bia')
    const other = await bia.db.rpc('flip_bank_entry_sign', { p_entry_id: id, p_today: TODAY })
    expect(other.data).toBe('not_found')
    expect(await entryOf()).toMatchObject({ kind: 'income' })
  })
})
