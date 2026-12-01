// "Categorize once, replicate" through the Data API, signed in as real users
// of the LOCAL stack. Bank links, feed rows and categories are written by the
// database or the sync in the app, so the fixtures write them as admin.
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import type { Scope } from '@/features/spaces/core/space'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  categorizeEntries,
  deleteRule,
  findSimilarBankEntries,
  listRules,
} from './categorize.write'

let ana: TestUser
let bia: TestUser
let accountId: string
let otherAccountId: string
let bakery: string
let feedAccountId: string | null = null

const owner = (scope: Scope) => ({ user_id: scope.userId, space_id: scope.spaceId })

async function seedAccount(user: TestUser, name: string): Promise<string> {
  const bankId = randomUUID()
  const id = randomUUID()
  await user.db
    .from('banks')
    .insert({ id: bankId, ...owner(user.scope), name: `Banco ${name}` })
    .throwOnError()
  await user.db
    .from('accounts')
    .insert({ id, ...owner(user.scope), bank_id: bankId, name, type: 'checking' })
    .throwOnError()
  return id
}

async function entry(
  user: TestUser,
  description: string,
  amountCents: number,
  over: {
    fromBank?: boolean
    kind?: 'income' | 'expense' | 'transfer'
    account?: string
    merchant?: string
  } = {},
): Promise<string> {
  const kind = over.kind ?? (amountCents < 0 ? 'expense' : 'income')
  const id = randomUUID()
  await user.db
    .from('entries')
    .insert({
      id,
      ...owner(user.scope),
      kind,
      description,
      amount_cents: amountCents,
      account_id: over.account ?? accountId,
      to_account_id: kind === 'transfer' ? otherAccountId : null,
      start_month: '2026-11-01',
      day: 10,
      recurrence: 'none',
    })
    .throwOnError()
  if (over.merchant !== undefined) {
    await adminDb()
      .from('bank_entry_links')
      .insert({
        ...owner(user.scope),
        entry_id: id,
        bank_transaction_id: await bankTransaction(user.scope, over.merchant),
      })
      .throwOnError()
  } else if (over.fromBank ?? true) {
    await adminDb()
      .from('bank_entry_links')
      .insert({ ...owner(user.scope), entry_id: id })
      .throwOnError()
  }
  return id
}

/** A bank transaction carrying the merchant (one feed account for the test). */
async function bankTransaction(scope: Scope, merchant: string): Promise<string> {
  const admin = adminDb()
  if (feedAccountId === null) {
    const { data } = await admin
      .from('bank_feed_accounts')
      .insert({
        ...owner(scope),
        source: 'pluggy',
        external_id: 'acc',
        item_id: 'item',
        institution: 'BTG',
        name: 'Conta',
        type: 'BANK',
        subtype: 'CHECKING_ACCOUNT',
        balance_cents: 0,
        synced_at: new Date().toISOString(),
      })
      .select('id')
      .single()
      .throwOnError()
    feedAccountId = data.id
  }
  const { data } = await admin
    .from('bank_transactions')
    .insert({
      ...owner(scope),
      feed_account_id: feedAccountId,
      external_id: randomUUID(),
      date: '2026-11-10',
      amount_cents: -1000,
      description: 'Compra no débito',
      status: 'POSTED',
      merchant_name: merchant,
      synced_at: new Date().toISOString(),
    })
    .select('id')
    .single()
    .throwOnError()
  return data.id
}

const rowOf = async (id: string) => {
  const { data } = await adminDb().from('entries').select('*').eq('id', id).single().throwOnError()
  return data
}

beforeEach(async () => {
  feedAccountId = null
  ana = await signUp('ana')
  bia = await signUp('bia')
  accountId = await seedAccount(ana, 'Conta')
  otherAccountId = await seedAccount(ana, 'Outra')
  const { data } = await adminDb()
    .from('categories')
    .insert({ ...owner(ana.scope), name: 'Padaria', group_name: 'Teste' })
    .select('id')
    .single()
    .throwOnError()
  bakery = data.id
})

describe('findSimilarBankEntries', () => {
  it('finds bank one-off entries with the same normalized description', async () => {
    const source = await entry(ana, 'ATM VENEZA 01', -1000)
    const small = await entry(ana, 'atm veneza 77', -1200)
    const big = await entry(ana, 'Atm Veneza', -35000)
    await entry(ana, 'ATM VENEZA manual', -1000, { fromBank: false })
    await entry(ana, 'ATM VENEZA', -1000, { fromBank: false })
    await entry(ana, 'Outra', -1000)
    const found = await findSimilarBankEntries(ana.scope, source)
    expect(found?.reference).toMatchObject({ id: source, amountCents: -1000 })
    expect(found?.candidates.map((c) => c.id).sort()).toEqual([small, big].sort())
    expect(found?.candidates[0]).toMatchObject({ date: '2026-11-10', accountId })
    expect(await findSimilarBankEntries(bia.scope, source)).toBeNull()
    // Bia's scope pointed at Ana's space: RLS hides it.
    expect(
      await findSimilarBankEntries({ userId: bia.id, spaceId: ana.scope.spaceId }, source),
    ).toBeNull()
  })
})

describe('merchant as similarity key', () => {
  it('matches by merchant when the entry has one, and records a merchant rule', async () => {
    const source = await entry(ana, 'Compra no débito', -1000, { merchant: 'Padaria Pão' })
    const same = await entry(ana, 'COMPRA NO DEBITO', -1100, { merchant: 'PADARIA PAO' })
    const otherText = await entry(ana, 'Pix', -900, { merchant: 'Padaria Pão' })
    await entry(ana, 'Compra no débito', -1000, { merchant: 'Uber' })
    await entry(ana, 'Compra no débito', -1000)
    const found = await findSimilarBankEntries(ana.scope, source)
    expect(found?.reference).toMatchObject({ merchantName: 'Padaria Pão', by: 'merchant' })
    expect(found?.candidates.map((c) => c.id).sort()).toEqual([same, otherText].sort())

    await categorizeEntries(ana.scope, {
      entryIds: [same],
      categoryId: bakery,
      ruleFromEntryId: source,
    })
    expect(await listRules(ana.scope)).toMatchObject([
      { pattern: null, merchantKey: 'padaria pao', categoryName: 'Padaria' },
    ])
  })
})

describe('categorizeEntries', () => {
  it('sets only category and budget group, never on transfers, budget group only on expenses', async () => {
    const out = await entry(ana, 'A', -1000)
    const manual = await entry(ana, 'B', -2000, { fromBank: false })
    const income = await entry(ana, 'C', 3000)
    const transfer = await entry(ana, 'D', -500, { kind: 'transfer' })
    const result = await categorizeEntries(ana.scope, {
      entryIds: [out, manual, income, transfer],
      categoryId: bakery,
      budgetGroup: 'essential',
    })
    expect(result).toEqual({ ok: true })
    expect(await rowOf(out)).toMatchObject({
      category_id: bakery,
      budget_group: 'essential',
      amount_cents: -1000,
    })
    expect(await rowOf(manual)).toMatchObject({ category_id: bakery, budget_group: 'essential' })
    expect(await rowOf(income)).toMatchObject({ category_id: bakery, budget_group: null })
    expect(await rowOf(transfer)).toMatchObject({ category_id: null, budget_group: null })

    // Only the budget group: the category stays.
    await categorizeEntries(ana.scope, { entryIds: [out], budgetGroup: 'comfort' })
    expect(await rowOf(out)).toMatchObject({ category_id: bakery, budget_group: 'comfort' })

    // Null clears.
    await categorizeEntries(ana.scope, { entryIds: [out], categoryId: null })
    expect(await rowOf(out)).toMatchObject({ category_id: null, budget_group: 'comfort' })
  })

  it('refuses entries, categories and budget groups of another space', async () => {
    const own = await entry(ana, 'A', -1000)
    const biaAccount = await seedAccount(bia, 'Bia')
    const theirs = await entry(bia, 'B', -1000, { account: biaAccount })
    expect(
      await categorizeEntries(ana.scope, { entryIds: [own, theirs], budgetGroup: 'essential' }),
    ).toEqual({ ok: false, reason: 'not_found' })
    expect(await rowOf(own)).toMatchObject({ budget_group: null })
    expect(await categorizeEntries(bia.scope, { entryIds: [theirs], categoryId: bakery })).toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
    // Bia aiming at Ana's space sees none of it (its budget groups neither) and touches nothing.
    expect(
      await categorizeEntries(
        { userId: bia.id, spaceId: ana.scope.spaceId },
        { entryIds: [own], budgetGroup: 'essential' },
      ),
    ).toEqual({ ok: false, reason: 'invalid_reference' })
    expect(
      await categorizeEntries(
        { userId: bia.id, spaceId: ana.scope.spaceId },
        { entryIds: [own], categoryId: null },
      ),
    ).toEqual({ ok: false, reason: 'not_found' })
    expect(await rowOf(own)).toMatchObject({ budget_group: null })
    await ana.db
      .from('budget_groups')
      .update({ archived_at: new Date().toISOString() })
      .eq('space_id', ana.scope.spaceId)
      .eq('key', 'comfort')
      .throwOnError()
    expect(await categorizeEntries(ana.scope, { entryIds: [own], budgetGroup: 'comfort' })).toEqual(
      { ok: false, reason: 'invalid_reference' },
    )
  })

  it('records a rule over the range of the checked amounts, and deletes it', async () => {
    const source = await entry(ana, 'ATM VENEZA 01', -1000)
    const a = await entry(ana, 'ATM VENEZA 02', -800)
    const b = await entry(ana, 'ATM VENEZA 03', -1500)
    await categorizeEntries(ana.scope, {
      entryIds: [a, b],
      categoryId: bakery,
      budgetGroup: 'essential',
      ruleFromEntryId: source,
    })
    const rules = await listRules(ana.scope)
    expect(rules).toMatchObject([
      {
        pattern: 'atm veneza',
        minCents: 800,
        maxCents: 1500,
        categoryId: bakery,
        budgetGroup: 'essential',
        budgetGroupName: 'Essencial',
      },
    ])
    expect(await listRules(bia.scope)).toEqual([])
    const id = rules[0]?.id ?? randomUUID()
    expect(await deleteRule(bia.scope, id)).toEqual({ ok: false, reason: 'not_found' })
    expect(await deleteRule(ana.scope, id)).toEqual({ ok: true })
    expect(await listRules(ana.scope)).toHaveLength(0)
  })
})
