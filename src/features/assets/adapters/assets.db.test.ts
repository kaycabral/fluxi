// Investments, loans and card limits through the Data API, as real users of the LOCAL stack.
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import { listGoals } from '@/features/goals/adapters/goals.repo'
import { saveGoal } from '@/features/goals/adapters/goals.write'
import { beforeEach, describe, expect, it } from 'vitest'
import { readAssets } from './assets.repo'
import { setInvestmentGoal } from './assets.write'

let ana: TestUser
let bia: TestUser

const owner = (user: TestUser) => ({ user_id: user.id, space_id: user.scope.spaceId })

async function goalOf(user: TestUser): Promise<string> {
  await saveGoal(
    user.scope,
    {
      id: null,
      name: 'Viagem',
      kind: 'purchase',
      budgetGroup: 'goals',
      targetCents: 100_000,
      targetMonth: '2027-04',
      monthlyCents: 10_000,
      initialCents: 0,
      withdrawalBps: 400,
      accountId: null,
    },
    '2026-12',
  )
  const [goal] = await listGoals(user.scope)
  if (goal === undefined) throw new Error('no goal')
  return goal.id
}

beforeEach(async () => {
  ana = await signUp('ana')
  bia = await signUp('bia')
  const service = adminDb()
  const from = { ...owner(ana), source: 'pluggy', institution: 'Banco Exemplo' }
  await service
    .from('bank_investments')
    .insert({
      ...from,
      external_id: 'inv-1',
      name: 'CDB Exemplo',
      balance_cents: 105_000,
      invested_cents: 100_000,
      profit_cents: 5_000,
      average_cents: 100_000,
    })
    .throwOnError()
  await service
    .from('bank_loans')
    .insert({
      ...from,
      external_id: 'loan-1',
      name: 'Crédito',
      contract_cents: 1000,
      remaining_cents: 800,
    })
    .throwOnError()
})

describe('assets', () => {
  it('reads only what is of the space', async () => {
    await expect(readAssets(ana.scope)).resolves.toMatchObject({
      investments: [{ name: 'CDB Exemplo', balanceCents: 105_000, goalId: null }],
      loans: [{ name: 'Crédito', remainingCents: 800, settled: false }],
      cards: [],
    })
    await expect(readAssets(bia.scope)).resolves.toEqual({ investments: [], loans: [], cards: [] })
  })

  it('tells the moves of an investment, and where the entry still is', async () => {
    const service = adminDb()
    const own = owner(ana)
    const one = async (query: PromiseLike<{ data: { id: string } | null }>) => {
      const { data } = await query
      if (data === null) throw new Error('not created')
      return data.id
    }
    const bank = await one(
      service
        .from('banks')
        .insert({ ...own, name: 'Banco' })
        .select('id')
        .single(),
    )
    const account = await one(
      service
        .from('accounts')
        .insert({ ...own, bank_id: bank, name: 'Conta', type: 'checking' })
        .select('id')
        .single(),
    )
    const feed = await one(
      service
        .from('bank_feed_accounts')
        .insert({
          ...own,
          source: 'pluggy',
          external_id: 'f',
          item_id: 'i',
          institution: 'Banco',
          name: 'Conta',
          type: 'BANK',
          subtype: 'CHECKING_ACCOUNT',
          balance_cents: 0,
          synced_at: new Date().toISOString(),
          account_id: account,
          mapping_source: 'manual',
        })
        .select('id')
        .single(),
    )
    const transaction = await one(
      service
        .from('bank_transactions')
        .insert({
          ...own,
          feed_account_id: feed,
          external_id: 't',
          date: '2026-12-10',
          amount_cents: 72_000,
          description: 'Resgate',
          status: 'POSTED',
          synced_at: new Date().toISOString(),
        })
        .select('id')
        .single(),
    )
    const entry = await one(
      service
        .from('entries')
        .insert({
          ...own,
          kind: 'income',
          description: 'Resgate',
          amount_cents: 72_000,
          account_id: account,
          start_month: '2026-12-01',
          day: 10,
          recurrence: 'none',
        })
        .select('id')
        .single(),
    )
    await service
      .from('bank_entry_links')
      .insert({ ...own, bank_transaction_id: transaction, entry_id: entry })
      .throwOnError()
    const [investment] = (await readAssets(ana.scope)).investments
    if (investment === undefined) throw new Error('no investment')
    const move = { ...own, investment_id: investment.id }
    await service
      .from('bank_investment_moves')
      .insert([
        { ...move, on_date: '2026-06-10', redeemed: false, gross_cents: 50_000, net_cents: 50_000 },
        {
          ...move,
          on_date: '2026-12-10',
          redeemed: true,
          gross_cents: 52_000,
          net_cents: 51_500,
          bank_transaction_id: transaction,
        },
      ])
      .throwOnError()
    const moves = async () => (await readAssets(ana.scope)).investments[0]?.moves
    expect(await moves()).toMatchObject([
      {
        date: '2026-12-10',
        redeemed: true,
        netCents: 51_500,
        transaction: { date: '2026-12-10', accountId: account, amountCents: 72_000 },
      },
      { date: '2026-06-10', redeemed: false, transaction: null },
    ])
    await service.from('entries').delete().eq('id', entry).throwOnError()
    expect(await moves()).toMatchObject([{ transaction: null }, { transaction: null }])
  })

  it('links an investment to a goal of the same space, and nobody else’s', async () => {
    const [investment] = (await readAssets(ana.scope)).investments
    if (investment === undefined) throw new Error('no investment')
    const goalId = await goalOf(ana)
    const link = { investmentId: investment.id, goalId }
    await expect(setInvestmentGoal(bia.scope, { ...link, goalId: null })).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    await expect(
      setInvestmentGoal(ana.scope, { ...link, goalId: await goalOf(bia) }),
    ).resolves.toEqual({ ok: false, reason: 'invalid_reference' })
    await expect(setInvestmentGoal(ana.scope, link)).resolves.toEqual({ ok: true })
    expect((await readAssets(ana.scope)).investments[0]?.goalId).toBe(goalId)
    // The goal goes, the investment stays.
    await ana.db.from('goals').delete().eq('id', goalId).throwOnError()
    expect((await readAssets(ana.scope)).investments).toMatchObject([{ goalId: null }])
  })

  it('never lets the user write what the bank says', async () => {
    const balance = await ana.db
      .from('bank_investments')
      .update({ balance_cents: 1 })
      .eq('space_id', ana.scope.spaceId)
    expect(balance.error?.code).toBe('42501')
    const loan = await ana.db.from('bank_loans').delete().eq('space_id', ana.scope.spaceId)
    expect(loan.error?.code).toBe('42501')
    const move = await ana.db.from('bank_investment_moves').delete().eq('user_id', ana.id)
    expect(move.error?.code).toBe('42501')
  })
})
