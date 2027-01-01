// @vitest-environment node
//
// "Usar no Fluxi" and "Juntar" through the Data API, signed in as real users
// (`pnpm test:integration`). The bank feed (item, card, transactions) is a
// fixture written with the local secret key, as the sync would store it.
import { sql } from '@/db/local-sql'
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import {
  deleteUnusedAccount,
  renameAccount,
  setAccountArchived,
} from '@/features/ledger/adapters/ledger.write'
import { loadManagedAccounts } from '@/features/ledger/adapters/managed-accounts'
import { projectLedger } from '@/features/ledger/adapters/projection'
import { accountBalancesOn } from '@/features/ledger/core/dashboard'
import type { Scope } from '@/features/spaces/core/space'
import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { linkFeedAccount, renameFeedAccount } from './feed-mapping'
import { mergeAccounts, previewMerge } from './merge.write'
import { assignFeedItem, createSpace, listFeedItems } from './space.repo'

const TODAY = '2026-11-25'

let ana: TestUser
let bia: TestUser
let cardFeedId: string
let checkingId: string

/** The data of a fixture query, throwing its error. */
function got<T>(result: PostgrestSingleResponse<T>): T {
  if (result.error) throw result.error
  return result.data
}

const entriesOf = async (scope: Scope) =>
  got(await adminDb().from('entries').select('*').eq('space_id', scope.spaceId))
const accountOf = async (id: string) =>
  got(await adminDb().from('accounts').select('*').eq('id', id).single())
const cardFeed = async () =>
  got(await adminDb().from('bank_feed_accounts').select('*').eq('id', cardFeedId).single())

beforeEach(async () => {
  ana = await signUp('ana')
  bia = await signUp('bia')
  const owner = { user_id: ana.id, space_id: ana.scope.spaceId }
  got(
    await adminDb()
      .from('bank_feed_items')
      .insert({ ...owner, item_id: 'item-1', space_source: 'manual', label: 'BTG' })
      .select('item_id'),
  )
  const feed = got(
    await adminDb()
      .from('bank_feed_accounts')
      .insert({
        ...owner,
        source: 'pluggy',
        external_id: 'card',
        item_id: 'item-1',
        institution: 'MeuPluggy',
        name: 'BTG Cartão',
        type: 'CREDIT',
        subtype: 'CREDIT_CARD',
        balance_cents: 30000,
        synced_at: '2026-11-25T00:00:00Z',
      })
      .select()
      .single(),
  )
  cardFeedId = feed.id
  got(
    await adminDb()
      .from('bank_transactions')
      .insert(
        [
          ['a', -10000, '2026-11-10'],
          ['b', -2000, '2026-11-12'],
        ].map(([externalId, amount, date]) => ({
          ...owner,
          feed_account_id: feed.id,
          external_id: String(externalId),
          date: String(date),
          amount_cents: Number(amount),
          description: `Banco ${externalId}`,
          status: 'POSTED',
          synced_at: '2026-11-25T00:00:00Z',
        })),
      )
      .select('id'),
  )
  const bank = got(
    await adminDb()
      .from('banks')
      .insert({ ...owner, name: 'Itaú' })
      .select()
      .single(),
  )
  checkingId = got(
    await adminDb()
      .from('accounts')
      .insert({ ...owner, bank_id: bank.id, name: 'Conta', type: 'checking' })
      .select()
      .single(),
  ).id
})

describe('linkFeedAccount (Data API)', () => {
  it('creates the account, materializes right away and leaves a linked one alone', async () => {
    expect(await linkFeedAccount(ana.id, cardFeedId, TODAY)).toEqual({ ok: true })
    const feed = await cardFeed()
    const created = await accountOf(feed.account_id ?? '')
    // Named after the institution derived from the feed ("BTG Cartão"), never "MeuPluggy".
    expect(created).toMatchObject({ name: 'Cartão', type: 'credit', space_id: ana.scope.spaceId })
    expect(feed.mapping_source).toBe('manual')
    const bank = got(await adminDb().from('banks').select('*').eq('id', created.bank_id).single())
    expect(bank.name).toBe('BTG Pactual')
    const entries = await entriesOf(ana.scope)
    expect(entries.map((e) => e.amount_cents).sort()).toEqual([-10000, -2000])
    // Anchored: −300,00 owed today = opening − 120,00.
    expect(created.opening_balance_cents).toBe(-30000 + 12000)

    expect(await linkFeedAccount(ana.id, cardFeedId, TODAY)).toEqual({ ok: true })
    expect((await cardFeed()).account_id).toBe(created.id)
    expect(await entriesOf(ana.scope)).toEqual(entries)
  })

  it('reuses the bank named like the institution', async () => {
    const bank = got(
      await adminDb()
        .from('banks')
        .insert({ user_id: ana.id, space_id: ana.scope.spaceId, name: 'btg' })
        .select()
        .single(),
    )
    await linkFeedAccount(ana.id, cardFeedId, TODAY)
    expect((await accountOf((await cardFeed()).account_id ?? '')).bank_id).toBe(bank.id)
  })

  it('refuses another user and a connection without a space', async () => {
    const refused = { ok: false, reason: 'not_found' }
    expect(await linkFeedAccount(bia.id, cardFeedId, TODAY)).toEqual(refused)
    got(
      await adminDb()
        .from('bank_feed_items')
        .update({ space_id: null })
        .eq('user_id', ana.id)
        .eq('item_id', 'item-1')
        .select('item_id'),
    )
    expect(await linkFeedAccount(ana.id, cardFeedId, TODAY)).toEqual(refused)
    expect(await entriesOf(ana.scope)).toHaveLength(0)
    expect((await cardFeed()).account_id).toBeNull()
  })

  it('archives a connected account, keeping its link and entries', async () => {
    await linkFeedAccount(ana.id, cardFeedId, TODAY)
    const id = (await cardFeed()).account_id ?? ''
    const before = await entriesOf(ana.scope)
    expect(before.length).toBeGreaterThan(0)
    expect(await renameAccount(ana.scope, { id, name: 'Cartão Visa' })).toEqual({ ok: true })
    expect(await setAccountArchived(ana.scope, { id, archived: true })).toEqual({ ok: true })
    expect((await cardFeed()).account_id).toBe(id)
    expect(await entriesOf(ana.scope)).toEqual(before)
    const archived = await accountOf(id)
    expect(archived.name).toBe('Cartão Visa')
    expect(archived.archived_at).not.toBeNull()
    expect(await setAccountArchived(ana.scope, { id, archived: false })).toEqual({ ok: true })
    expect(await setAccountArchived(bia.scope, { id, archived: true })).toEqual({
      ok: false,
      reason: 'not_found',
    })
  })

  it('names an account not in use, which keeps the name when it is used or moved', async () => {
    const input = { feedAccountId: cardFeedId, name: 'Cartão antigo' }
    expect(await renameFeedAccount(bia.id, input)).toEqual({ ok: false, reason: 'not_found' })
    expect(await renameFeedAccount(ana.id, input)).toEqual({ ok: true })
    expect((await cardFeed()).account_id).toBeNull()

    const spaceId = randomUUID()
    await createSpace(ana.id, { id: spaceId, name: 'Outro', icon: 'store' })
    expect(await assignFeedItem(ana.id, 'item-1', spaceId, TODAY)).toBe(true)
    const [moved] = (await listFeedItems(ana.id))[0]!.feedAccounts
    expect(moved?.nickname).toBe('Cartão antigo')
    // With movement, the move links it right away: the account made takes the name.
    expect((await accountOf(moved?.accountId ?? '')).name).toBe('Cartão antigo')
  })

  it('uses the name given before, and leaves the ones made earlier alone', async () => {
    await renameFeedAccount(ana.id, { feedAccountId: cardFeedId, name: 'Cartão antigo' })
    await linkFeedAccount(ana.id, cardFeedId, TODAY)
    const id = (await cardFeed()).account_id ?? ''
    expect((await accountOf(id)).name).toBe('Cartão antigo')
    got(
      await adminDb()
        .from('bank_feed_accounts')
        .update({ account_id: checkingId })
        .eq('id', cardFeedId)
        .select('id'),
    )
    expect((await accountOf(checkingId)).name).toBe('Conta')
  })

  it('reads the branch from what the bank sent, at every write of the account', async () => {
    const payload = JSON.stringify({ bankData: { transferNumber: '000/0020/11111-1' } })
    await sql`insert into private.bank_raw_records (user_id, source, kind, external_id, item_id, payload)
      values (${ana.id}, 'pluggy', 'account', 'card', 'item-1', ${payload}::jsonb)`
    expect((await cardFeed()).agency).toBeNull()
    await renameFeedAccount(ana.id, { feedAccountId: cardFeedId, name: 'Conta' })
    expect((await cardFeed()).agency).toBe('0020')
    expect((await listFeedItems(ana.id))[0]?.feedAccounts[0]?.agency).toBe('0020')
  })

  it('deletes an archived account nothing uses, with its bank, and no other', async () => {
    const remove = (scope = ana.scope, id = checkingId) => deleteUnusedAccount(scope, id)
    const deletable = async () =>
      (await loadManagedAccounts(ana.scope, TODAY)).accounts
        .filter((a) => a.deletable)
        .map((a) => a.id)
    const refused = (reason: string) => ({ ok: false, reason })
    expect(await remove()).toEqual(refused('not_found'))
    expect(await deletable()).toEqual([])
    await setAccountArchived(ana.scope, { id: checkingId, archived: true })
    expect(await remove(bia.scope)).toEqual(refused('not_found'))

    await linkFeedAccount(ana.id, cardFeedId, TODAY)
    const cardId = (await cardFeed()).account_id ?? ''
    await setAccountArchived(ana.scope, { id: cardId, archived: true })
    expect(await remove(ana.scope, cardId)).toEqual(refused('account_in_use'))

    const owner = { user_id: ana.id, space_id: ana.scope.spaceId }
    const entry = got(
      await adminDb()
        .from('entries')
        .insert({
          ...owner,
          kind: 'expense',
          description: 'Manual',
          amount_cents: -700,
          account_id: checkingId,
          start_month: '2026-10-01',
          day: 5,
          recurrence: 'none',
        })
        .select('id')
        .single(),
    )
    expect(await deletable()).toEqual([])
    expect(await remove()).toEqual(refused('account_in_use'))
    got(await adminDb().from('entries').delete().eq('id', entry.id).select('id'))

    expect(await deletable()).toEqual([checkingId])
    expect(await remove()).toEqual({ ok: true })
    const left = got(await adminDb().from('accounts').select('id').eq('user_id', ana.id))
    expect(left).toEqual([{ id: cardId }])
    const banks = got(await adminDb().from('banks').select('name').eq('user_id', ana.id))
    expect(banks.map((b) => b.name)).not.toContain('Itaú')
  })

  it('stops using a bank account without movement, which keeps its name and stays out', async () => {
    got(
      await adminDb()
        .from('bank_transactions')
        .delete()
        .eq('feed_account_id', cardFeedId)
        .select('id'),
    )
    await linkFeedAccount(ana.id, cardFeedId, TODAY)
    const id = (await cardFeed()).account_id ?? ''
    await renameAccount(ana.scope, { id, name: 'Inativa' })
    // It owes something: not idle.
    expect(await deleteUnusedAccount(ana.scope, id)).toEqual({
      ok: false,
      reason: 'account_in_use',
    })
    got(
      await adminDb()
        .from('bank_feed_accounts')
        .update({ balance_cents: 0 })
        .eq('id', cardFeedId)
        .select('id'),
    )
    const { accounts } = await loadManagedAccounts(ana.scope, TODAY)
    expect(accounts.filter((a) => a.deletable).map((a) => a.id)).toEqual([id])
    expect(await deleteUnusedAccount(ana.scope, id)).toEqual({ ok: true })
    const gone = { account_id: null, mapping_source: 'manual', nickname: 'Inativa' }
    expect(await cardFeed()).toMatchObject(gone)
    // Neither the next sync nor anything else brings it back on its own.
    got(
      await adminDb().rpc('bank_sync_materialize', {
        p_user: ana.id,
        p_space: ana.scope.spaceId,
        p_today: TODAY,
      }),
    )
    expect(await cardFeed()).toMatchObject(gone)

    await linkFeedAccount(ana.id, cardFeedId, TODAY)
    expect((await accountOf((await cardFeed()).account_id ?? '')).name).toBe('Inativa')
  })

  it('merges a hand-made account into the connected one, whose balance stays the bank’s', async () => {
    await linkFeedAccount(ana.id, cardFeedId, TODAY)
    const cardId = (await cardFeed()).account_id ?? ''
    const owner = { user_id: ana.id, space_id: ana.scope.spaceId }
    const oldBank = got(
      await adminDb()
        .from('banks')
        .insert({ ...owner, name: 'Antigo' })
        .select()
        .single(),
    )
    const old = got(
      await adminDb()
        .from('accounts')
        .insert({
          ...owner,
          bank_id: oldBank.id,
          name: 'Velho',
          // Neither the kind nor being archived matters: the user picks.
          type: 'checking',
          archived_at: '2026-11-20T00:00:00Z',
          opening_balance_cents: 5000,
        })
        .select()
        .single(),
    )
    const entry = (patch: object) => ({
      ...owner,
      kind: 'expense' as const,
      description: 'Manual',
      amount_cents: -700,
      account_id: old.id,
      start_month: '2026-10-01',
      day: 5,
      recurrence: 'none' as const,
      ...patch,
    })
    got(
      await adminDb()
        .from('entries')
        .insert([
          entry({}),
          entry({ recurrence: 'monthly', amount_cents: -100 }),
          entry({ kind: 'transfer', account_id: checkingId, to_account_id: old.id }),
          entry({ kind: 'transfer', to_account_id: cardId }),
        ])
        .select('id'),
    )
    const today = async () => {
      const month = TODAY.slice(0, 7)
      const { months } = await projectLedger(ana.scope, { from: month, to: month }, TODAY)
      return accountBalancesOn(months[0]!, Number(TODAY.slice(8)))
    }
    const opening = (await accountOf(cardId)).opening_balance_cents
    expect((await today())[cardId]).toBe(-30000)
    const checking = (await today())[checkingId]
    const input = { fromId: old.id, intoId: cardId }
    expect(await previewMerge(ana.id, input)).toEqual({ moved: 3, dropped: 1 })

    // Only into the bank's account.
    expect(await mergeAccounts(ana.id, { fromId: cardId, intoId: old.id })).toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
    expect(await mergeAccounts(ana.id, { ...input, intoId: checkingId })).toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
    expect(await mergeAccounts(bia.id, input)).toEqual({ ok: false, reason: 'not_found' })
    expect(await previewMerge(bia.id, input)).toBeNull()

    expect(await mergeAccounts(ana.id, input)).toEqual({ ok: true })
    const after = await entriesOf(ana.scope)
    expect(after).toHaveLength(2 + 3)
    expect(after.some((e) => e.account_id === old.id || e.to_account_id === old.id)).toBe(false)
    expect((await accountOf(cardId)).opening_balance_cents).toBe(opening)
    expect((await today())[cardId]).toBe(-30000)
    expect((await today())[checkingId]).toBe(checking)
    const banks = got(await adminDb().from('banks').select('id').eq('user_id', ana.id))
    expect(banks.map((b) => b.id)).not.toContain(oldBank.id)
  })
})
