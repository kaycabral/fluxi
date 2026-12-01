// @vitest-environment node
//
// "Conta no Fluxi" through the Data API, signed in as real users
// (`pnpm test:integration`). The bank feed (item, card, transactions) is a
// fixture written with the local secret key, as the sync would store it.
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import { renameAccount, setAccountArchived } from '@/features/ledger/adapters/ledger.write'
import type { Scope } from '@/features/spaces/core/space'
import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it } from 'vitest'
import { mapFeedAccount } from './feed-mapping'
import { createSpace } from './space.repo'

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

describe('mapFeedAccount (Data API)', () => {
  it('creates the account, materializes right away, and remaps/unmaps cleanly', async () => {
    expect(
      await mapFeedAccount(
        ana.id,
        { feedAccountId: cardFeedId, target: { kind: 'create' } },
        TODAY,
      ),
    ).toEqual({ ok: true })
    const feed = await cardFeed()
    const created = await accountOf(feed.account_id ?? '')
    // Named after the institution derived from the feed ("BTG Cartão"), never "MeuPluggy".
    expect(created).toMatchObject({ name: 'Cartão', type: 'credit', space_id: ana.scope.spaceId })
    expect(feed.mapping_source).toBe('manual')
    const bank = got(await adminDb().from('banks').select('*').eq('id', created.bank_id).single())
    expect(bank.name).toBe('BTG Pactual')
    expect((await entriesOf(ana.scope)).map((e) => e.amount_cents).sort()).toEqual([-10000, -2000])
    // Anchored: −300,00 owed today = opening − 120,00.
    expect(created.opening_balance_cents).toBe(-30000 + 12000)

    // "Criar conta" again reuses the bank named like the institution.
    const reuse = await mapFeedAccount(
      ana.id,
      { feedAccountId: cardFeedId, target: { kind: 'create' } },
      TODAY,
    )
    expect(reuse).toEqual({ ok: true })
    const second = await accountOf((await cardFeed()).account_id ?? '')
    expect(second.bank_id).toBe(created.bank_id)

    // Remap onto another credit account: the old entries go, new ones come.
    const other = got(
      await adminDb()
        .from('accounts')
        .insert({
          user_id: ana.id,
          space_id: ana.scope.spaceId,
          bank_id: created.bank_id,
          name: 'Cartão 2',
          type: 'credit',
        })
        .select()
        .single(),
    )
    const before = (await entriesOf(ana.scope)).map((e) => e.id)
    expect(
      await mapFeedAccount(
        ana.id,
        { feedAccountId: cardFeedId, target: { kind: 'account', accountId: other.id } },
        TODAY,
      ),
    ).toEqual({ ok: true })
    const after = await entriesOf(ana.scope)
    expect(after.every((e) => e.account_id === other.id && !before.includes(e.id))).toBe(true)
    expect(after).toHaveLength(2)
    expect((await accountOf(created.id)).opening_balance_cents).toBe(-18000)

    // Unmap: the bank entries go, nothing else.
    expect(
      await mapFeedAccount(ana.id, { feedAccountId: cardFeedId, target: { kind: 'none' } }, TODAY),
    ).toEqual({ ok: true })
    expect(await entriesOf(ana.scope)).toHaveLength(0)
    const links = got(await adminDb().from('bank_entry_links').select('id').eq('user_id', ana.id))
    expect(links).toHaveLength(0)
  })

  it('refuses incompatible, foreign and archived targets, and other users', async () => {
    const target = (accountId: string) => ({
      feedAccountId: cardFeedId,
      target: { kind: 'account' as const, accountId },
    })
    expect(await mapFeedAccount(ana.id, target(checkingId), TODAY)).toEqual({
      ok: false,
      reason: 'invalid_account',
    })
    const workId = crypto.randomUUID()
    await createSpace(ana.id, { id: workId, name: 'Empresa' })
    const workBank = got(
      await adminDb()
        .from('banks')
        .insert({ user_id: ana.id, space_id: workId, name: 'B' })
        .select()
        .single(),
    )
    const workCard = got(
      await adminDb()
        .from('accounts')
        .insert({
          user_id: ana.id,
          space_id: workId,
          bank_id: workBank.id,
          name: 'C',
          type: 'credit',
        })
        .select()
        .single(),
    )
    expect(await mapFeedAccount(ana.id, target(workCard.id), TODAY)).toMatchObject({ ok: false })
    // Another user's credit account is invisible: never a valid target.
    const biaBank = got(
      await adminDb()
        .from('banks')
        .insert({ user_id: bia.id, space_id: bia.scope.spaceId, name: 'B' })
        .select()
        .single(),
    )
    const biaCard = got(
      await adminDb()
        .from('accounts')
        .insert({
          user_id: bia.id,
          space_id: bia.scope.spaceId,
          bank_id: biaBank.id,
          name: 'C',
          type: 'credit',
        })
        .select()
        .single(),
    )
    expect(await mapFeedAccount(ana.id, target(biaCard.id), TODAY)).toEqual({
      ok: false,
      reason: 'invalid_account',
    })
    expect(
      await mapFeedAccount(
        bia.id,
        { feedAccountId: cardFeedId, target: { kind: 'create' } },
        TODAY,
      ),
    ).toEqual({ ok: false, reason: 'not_found' })
    // An unassigned connection cannot be mapped.
    got(
      await adminDb()
        .from('bank_feed_items')
        .update({ space_id: null })
        .eq('user_id', ana.id)
        .eq('item_id', 'item-1')
        .select('item_id'),
    )
    expect(
      await mapFeedAccount(
        ana.id,
        { feedAccountId: cardFeedId, target: { kind: 'create' } },
        TODAY,
      ),
    ).toEqual({ ok: false, reason: 'not_found' })
    expect(await entriesOf(ana.scope)).toHaveLength(0)
    expect((await cardFeed()).account_id).toBeNull()
  })

  it('refuses to archive a connected account until it is unmapped', async () => {
    await mapFeedAccount(ana.id, { feedAccountId: cardFeedId, target: { kind: 'create' } }, TODAY)
    const id = (await cardFeed()).account_id ?? ''
    expect(await setAccountArchived(ana.scope, { id, archived: true })).toEqual({
      ok: false,
      reason: 'account_connected',
    })
    expect(await renameAccount(ana.scope, { id, name: 'Cartão Visa' })).toEqual({ ok: true })
    await mapFeedAccount(ana.id, { feedAccountId: cardFeedId, target: { kind: 'none' } }, TODAY)
    expect(await setAccountArchived(ana.scope, { id, archived: true })).toEqual({ ok: true })
    const archived = await accountOf(id)
    expect(archived.name).toBe('Cartão Visa')
    expect(archived.archived_at).not.toBeNull()
    expect(await setAccountArchived(ana.scope, { id, archived: false })).toEqual({ ok: true })
    expect(await setAccountArchived(bia.scope, { id, archived: true })).toEqual({
      ok: false,
      reason: 'not_found',
    })
  })
})
