import {
  listSpaceConnections,
  listUnlinkedConnectedInstitutions,
} from '@/features/ledger/adapters/connections.repo'
import { loadManagedAccounts } from '@/features/ledger/adapters/managed-accounts'
// @vitest-environment node
//
// Spaces and bank connections through the Data API, signed in as real users
// (`pnpm test:integration`). Bank feed rows are fixtures written with the
// local secret key: in the app only the sync (`fluxi_sync`) writes them.
import type { Tables } from '@/db'
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import {} from '@/features/ledger/adapters/ledger.repo'
import type { Scope } from '@/features/spaces/core/space'
import type { PostgrestSingleResponse } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  archiveSpace,
  assignFeedItem,
  createSpace,
  ensurePersonalSpace,
  listFeedItems,
  listSpaces,
  updateSpace,
} from './space.repo'

const TODAY = '2026-11-25'

let ana: TestUser
let bia: TestUser
let work: Scope

/** The data of a fixture query, throwing its error. */
function got<T>(result: PostgrestSingleResponse<T>): T {
  if (result.error) throw result.error
  return result.data
}

async function feedAccount(
  scope: Scope,
  itemId: string,
  externalId: string,
  txIds: string[],
): Promise<Tables<'bank_feed_accounts'>> {
  const row = got(
    await adminDb()
      .from('bank_feed_accounts')
      .insert({
        user_id: scope.userId,
        space_id: scope.spaceId,
        source: 'pluggy',
        external_id: externalId,
        item_id: itemId,
        institution: 'Banco X',
        name: `Conta ${externalId}`,
        type: 'BANK',
        subtype: 'CHECKING_ACCOUNT',
        balance_cents: 100,
        synced_at: '2026-11-01T00:00:00Z',
      })
      .select()
      .single(),
  )
  if (txIds.length > 0) {
    got(
      await adminDb()
        .from('bank_transactions')
        .insert(
          txIds.map((id) => ({
            user_id: scope.userId,
            space_id: scope.spaceId,
            feed_account_id: row.id,
            external_id: id,
            date: '2026-10-01',
            amount_cents: -500,
            description: id,
            status: 'POSTED',
            synced_at: '2026-11-01T00:00:00Z',
          })),
        )
        .select('id'),
    )
  }
  return row
}

async function bankAccount(scope: Scope, name = 'C') {
  const bank = got(
    await adminDb()
      .from('banks')
      .insert({ user_id: scope.userId, space_id: scope.spaceId, name: 'B' })
      .select()
      .single(),
  )
  return got(
    await adminDb()
      .from('accounts')
      .insert({
        user_id: scope.userId,
        space_id: scope.spaceId,
        bank_id: bank.id,
        name,
        type: 'checking',
      })
      .select()
      .single(),
  )
}

const feedRows = async (userId: string) =>
  got(await adminDb().from('bank_feed_accounts').select('*').eq('user_id', userId))
const txRows = async (userId: string) =>
  got(
    await adminDb()
      .from('bank_transactions')
      .select('*')
      .eq('user_id', userId)
      .order('external_id'),
  )
const entryRows = async (userId: string) =>
  got(await adminDb().from('entries').select('*').eq('user_id', userId))
const itemRow = async (userId: string, itemId: string) =>
  got(
    await adminDb()
      .from('bank_feed_items')
      .select('*')
      .eq('user_id', userId)
      .eq('item_id', itemId)
      .single(),
  )

async function items(rows: { user: TestUser; itemId: string; label?: string }[]) {
  got(
    await adminDb()
      .from('bank_feed_items')
      .insert(
        rows.map((r) => ({
          user_id: r.user.id,
          item_id: r.itemId,
          space_id: r.user.scope.spaceId,
          space_source: 'manual',
          label: r.label ?? null,
        })),
      )
      .select('item_id'),
  )
}

async function businessSpace(user: TestUser, name = 'Loja'): Promise<Scope> {
  const id = crypto.randomUUID()
  await createSpace(user.id, { id, name })
  return { userId: user.id, spaceId: id }
}

describe('assignFeedItem (Data API)', () => {
  beforeEach(async () => {
    ana = await signUp('ana')
    bia = await signUp('bia')
    work = await businessSpace(ana)
    await items([
      { user: ana, itemId: 'item-1' },
      { user: ana, itemId: 'item-2' },
      { user: bia, itemId: 'item-1' },
    ])
  })

  it('moves the connection data to the new space and clears the mapping', async () => {
    const moving = await feedAccount(ana.scope, 'item-1', 'acc-1', ['t1', 't2'])
    await feedAccount(ana.scope, 'item-2', 'acc-2', ['t3'])
    await feedAccount(bia.scope, 'item-1', 'acc-1', ['t1'])
    const mapped = await bankAccount(ana.scope)
    got(
      await adminDb()
        .from('bank_feed_accounts')
        .update({ account_id: mapped.id })
        .eq('id', moving.id)
        .select('id'),
    )
    const base = {
      user_id: ana.id,
      space_id: ana.scope.spaceId,
      kind: 'expense' as const,
      account_id: mapped.id,
      start_month: '2026-11-01',
      recurrence: 'none' as const,
    }
    got(
      await adminDb()
        .from('entries')
        .insert({ ...base, description: 'Aluguel', amount_cents: 100, day: 5 })
        .select('id'),
    )
    // What the sync materialized from t1: an entry linked to the transaction.
    const t1 = (await txRows(ana.id)).find(
      (t) => t.external_id === 't1' && t.space_id === ana.scope.spaceId,
    )
    const fromBank = got(
      await adminDb()
        .from('entries')
        .insert({ ...base, description: 'Banco t1', amount_cents: -100, day: 1 })
        .select()
        .single(),
    )
    got(
      await adminDb()
        .from('bank_entry_links')
        .insert({
          user_id: ana.id,
          space_id: ana.scope.spaceId,
          bank_transaction_id: t1?.id ?? null,
          entry_id: fromBank.id,
        })
        .select('id'),
    )
    const before = (await listFeedItems(ana.id)).find((i) => i.itemId === 'item-1')
    expect(before).toMatchObject({ transactionCount: 2, accounts: ['Conta acc-1'] })
    expect(before?.feedAccounts[0]).toMatchObject({ entryCount: 1, transactionCount: 2 })

    expect(await assignFeedItem(ana.id, 'item-1', work.spaceId, TODAY)).toBe(true)

    const feeds = await feedRows(ana.id)
    const moved = feeds.find((f) => f.external_id === 'acc-1')
    // The old mapping is gone; the new space auto-links it (it has movement).
    expect(moved).toMatchObject({
      space_id: work.spaceId,
      mapping_source: 'auto',
      item_id: 'item-1',
    })
    expect(moved?.account_id).not.toBe(mapped.id)
    const relinked = got(
      await adminDb()
        .from('accounts')
        .select('space_id')
        .eq('id', moved?.account_id ?? '')
        .single(),
    )
    expect(relinked.space_id).toBe(work.spaceId)
    expect(feeds.find((f) => f.external_id === 'acc-2')?.space_id).toBe(ana.scope.spaceId)
    const txs = await txRows(ana.id)
    expect(txs.filter((t) => t.space_id === work.spaceId).map((t) => t.external_id)).toEqual([
      't1',
      't2',
    ])
    expect(txs.every((t) => t.space_id !== work.spaceId || t.feed_account_id === moved?.id)).toBe(
      true,
    )
    expect(txs.filter((t) => t.space_id === ana.scope.spaceId).map((t) => t.external_id)).toEqual([
      't3',
    ])
    expect((await itemRow(ana.id, 'item-1')).space_id).toBe(work.spaceId)
    // Planned entries and the other user stay untouched; what was materialized
    // from the moved transactions leaves with its links.
    const entries = await entryRows(ana.id)
    expect(
      entries.filter((e) => e.space_id === ana.scope.spaceId).map((e) => e.description),
    ).toEqual(['Aluguel'])
    expect(
      entries
        .filter((e) => e.space_id === work.spaceId)
        .map((e) => e.description)
        .sort(),
    ).toEqual(['t1', 't2'])
    const links = got(await adminDb().from('bank_entry_links').select('*').eq('user_id', ana.id))
    expect(links.every((l) => l.space_id === work.spaceId)).toBe(true)
    expect((await feedRows(bia.id)).map((f) => f.space_id)).toEqual([bia.scope.spaceId])
    expect(await txRows(bia.id)).toHaveLength(1)
  })

  it('makes the user choice manual and drops the suggestion', async () => {
    got(
      await adminDb()
        .from('bank_feed_items')
        .update({ space_id: null, space_source: null, suggested_space_name: 'ACME' })
        .eq('user_id', ana.id)
        .eq('item_id', 'item-1')
        .select('item_id'),
    )
    expect(await assignFeedItem(ana.id, 'item-1', work.spaceId, TODAY)).toBe(true)
    expect(await itemRow(ana.id, 'item-1')).toMatchObject({
      space_id: work.spaceId,
      space_source: 'manual',
      suggested_space_name: null,
    })
  })

  it('merges with the same external account already in the destination', async () => {
    await feedAccount(ana.scope, 'item-1', 'acc-1', ['t1', 't2'])
    const twin = await feedAccount(work, 'item-1', 'acc-1', ['t2', 't3'])

    expect(await assignFeedItem(ana.id, 'item-1', work.spaceId, TODAY)).toBe(true)

    expect((await feedRows(ana.id)).map((f) => [f.id, f.space_id])).toEqual([
      [twin.id, work.spaceId],
    ])
    const txs = await txRows(ana.id)
    expect(txs.map((t) => t.external_id)).toEqual(['t1', 't2', 't3'])
    expect(txs.every((t) => t.feed_account_id === twin.id && t.space_id === work.spaceId)).toBe(
      true,
    )

    // And back again: everything returns to the personal space, nothing duplicated.
    expect(await assignFeedItem(ana.id, 'item-1', ana.scope.spaceId, TODAY)).toBe(true)
    expect((await feedRows(ana.id)).map((f) => f.space_id)).toEqual([ana.scope.spaceId])
    expect((await txRows(ana.id)).map((t) => t.space_id)).toEqual([
      ana.scope.spaceId,
      ana.scope.spaceId,
      ana.scope.spaceId,
    ])
  })

  it('refuses a foreign or archived space and keeps data on unassign', async () => {
    await feedAccount(ana.scope, 'item-1', 'acc-1', ['t1'])
    expect(await assignFeedItem(ana.id, 'item-1', bia.scope.spaceId, TODAY)).toBe(false)
    // Bia has no `item-2`; Ana's is invisible to her.
    expect(await assignFeedItem(bia.id, 'item-2', bia.scope.spaceId, TODAY)).toBe(false)
    expect((await itemRow(ana.id, 'item-2')).space_id).toBe(ana.scope.spaceId)
    expect(await archiveSpace(ana.id, work.spaceId)).toBe(true)
    expect(await assignFeedItem(ana.id, 'item-1', work.spaceId, TODAY)).toBe(false)
    expect((await feedRows(ana.id)).map((f) => f.space_id)).toEqual([ana.scope.spaceId])

    expect(await assignFeedItem(ana.id, 'item-1', null, TODAY)).toBe(true)
    expect(await itemRow(ana.id, 'item-1')).toMatchObject({
      space_id: null,
      space_source: 'manual',
    })
    expect((await feedRows(ana.id)).map((f) => f.space_id)).toEqual([ana.scope.spaceId])
    expect(await txRows(ana.id)).toHaveLength(1)
  })

  it('never lists another user’s connections', async () => {
    await feedAccount(bia.scope, 'item-1', 'acc-9', ['t9'])
    const mine = await listFeedItems(ana.id)
    expect(mine.map((i) => i.itemId).sort()).toEqual(['item-1', 'item-2'])
    expect(mine.every((i) => i.feedAccounts.length === 0 && i.transactionCount === 0)).toBe(true)
  })
})

describe('spaces (Data API)', () => {
  beforeEach(async () => {
    ana = await signUp('ana')
    bia = await signUp('bia')
  })

  it('gives the personal space a person and a created one the chosen icon (briefcase by default)', async () => {
    await createSpace(ana.id, { id: crypto.randomUUID(), name: 'Freela' })
    const casa = crypto.randomUUID()
    await createSpace(ana.id, { id: casa, name: 'Casa', icon: 'house' })
    // A replay of the same id is a no-op.
    await createSpace(ana.id, { id: casa, name: 'Outra', icon: 'plane' })
    expect((await listSpaces(ana.id)).map((s) => [s.name, s.kind, s.icon])).toEqual([
      ['Pessoal', 'personal', 'user'],
      ['Freela', 'business', 'briefcase'],
      ['Casa', 'business', 'house'],
    ])
    // Seeded like any space: budget groups and categories.
    const groups = got(await ana.db.from('budget_groups').select('key').eq('space_id', casa))
    expect(groups.length).toBeGreaterThan(0)
  })

  it('refuses a space id that is another user’s', async () => {
    await expect(
      createSpace(ana.id, { id: bia.scope.spaceId, name: 'Hack' }),
    ).resolves.toBeUndefined()
    expect((await listSpaces(bia.id)).map((s) => s.name)).toEqual(['Pessoal'])
    expect((await listSpaces(ana.id)).map((s) => s.name)).toEqual(['Pessoal'])
  })

  it('renames the personal space and changes its icon, only for its owner', async () => {
    await expect(
      updateSpace(bia.id, { id: ana.scope.spaceId, name: 'Hack', icon: 'plane' }),
    ).resolves.toBe(false)
    await expect(
      updateSpace(ana.id, { id: ana.scope.spaceId, name: 'Casa', icon: 'house' }),
    ).resolves.toBe(true)
    const [personal] = await listSpaces(ana.id)
    expect(personal).toMatchObject({ name: 'Casa', icon: 'house', kind: 'personal' })
    const [biaSpace] = await listSpaces(bia.id)
    expect(biaSpace).toMatchObject({ name: 'Pessoal', icon: 'user' })
  })

  it('refuses an unknown icon key', async () => {
    const { error } = await ana.db
      .from('spaces')
      .update({ icon: 'rocket' })
      .eq('id', ana.scope.spaceId)
    expect(error?.code).toBe('23514')
  })

  it('archives only non-personal spaces of the user, keeping the first archive time', async () => {
    const shop = await businessSpace(ana)
    expect(await archiveSpace(ana.id, ana.scope.spaceId)).toBe(false)
    expect(await archiveSpace(bia.id, shop.spaceId)).toBe(false)
    expect(await archiveSpace(ana.id, shop.spaceId)).toBe(true)
    const first = got(
      await adminDb().from('spaces').select('archived_at').eq('id', shop.spaceId).single(),
    )
    expect(await archiveSpace(ana.id, shop.spaceId)).toBe(true)
    const again = got(
      await adminDb().from('spaces').select('archived_at').eq('id', shop.spaceId).single(),
    )
    expect(again.archived_at).toBe(first.archived_at)
    expect((await listSpaces(ana.id)).map((s) => [s.name, s.archived])).toEqual([
      ['Pessoal', false],
      ['Loja', true],
    ])
  })

  it('heals the personal space of the session user only', async () => {
    await expect(ensurePersonalSpace(ana.id)).resolves.toBe(ana.scope.spaceId)
  })

  it('lists the accounts of one space with their bank, archived ones without a balance', async () => {
    const shop = await businessSpace(ana)
    const personal = await bankAccount(ana.scope, 'Conta')
    const old = await bankAccount(ana.scope, 'Velha')
    await bankAccount(shop, 'Caixa')
    got(
      await adminDb()
        .from('accounts')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', old.id)
        .select('id'),
    )
    await bankAccount(bia.scope, 'Dela')
    const { banks, accounts } = await loadManagedAccounts(ana.scope, '2026-11-15')
    const common = { bankName: 'B', type: 'checking', connected: false, numberHints: [] }
    expect(accounts).toHaveLength(2)
    expect(accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ...common, id: personal.id, name: 'Conta', archived: false }),
        expect.objectContaining({
          ...common,
          id: old.id,
          name: 'Velha',
          archived: true,
          balanceCents: 0,
        }),
      ]),
    )
    expect(banks.map((b) => b.name)).toEqual(accounts.map((a) => a.bankName))
  })
})

describe('connection status and connected banks (Data API)', () => {
  beforeEach(async () => {
    ana = await signUp('ana')
    bia = await signUp('bia')
    work = await businessSpace(ana)
    await items([
      { user: ana, itemId: 'item-1' },
      { user: ana, itemId: 'item-2', label: 'Inter' },
      { user: bia, itemId: 'item-1' },
    ])
  })

  it('reports the latest movement of each feed account, only from its own transactions', async () => {
    const quiet = await feedAccount(ana.scope, 'item-1', 'acc-quiet', [])
    const busy = await feedAccount(ana.scope, 'item-1', 'acc-busy', ['t1'])
    got(
      await adminDb()
        .from('bank_feed_accounts')
        .update({ card_status: 'blocked' })
        .eq('id', quiet.id)
        .select('id'),
    )
    // Bia's newer transaction never leaks into Ana's account.
    await feedAccount(bia.scope, 'item-1', 'acc-busy', ['t9'])
    got(
      await adminDb()
        .from('bank_transactions')
        .update({ date: '2026-11-20' })
        .eq('user_id', bia.id)
        .select('id'),
    )
    const [item] = await listFeedItems(ana.id)
    const byId = new Map((item?.feedAccounts ?? []).map((f) => [f.id, f]))
    expect(byId.get(busy.id)).toMatchObject({ lastMovement: '2026-10-01', cardStatus: null })
    expect(byId.get(quiet.id)).toMatchObject({ lastMovement: null, cardStatus: 'blocked' })
  })

  it('lists the connected institutions of the space that have no linked account', async () => {
    // The stored institution is the proxy connector's: named from the accounts instead.
    const feed = await feedAccount(ana.scope, 'item-1', 'acc-1', [])
    got(
      await adminDb()
        .from('bank_feed_accounts')
        .update({ institution: 'MeuPluggy', name: 'Nu Pagamentos S.A. - Instituição de Pagamento' })
        .eq('id', feed.id)
        .select('id'),
    )
    await expect(listUnlinkedConnectedInstitutions(ana.scope)).resolves.toEqual(['Inter', 'Nubank'])
    const account = await bankAccount(ana.scope)
    got(
      await adminDb()
        .from('bank_feed_accounts')
        .update({ account_id: account.id })
        .eq('id', feed.id)
        .select('id'),
    )
    await expect(listUnlinkedConnectedInstitutions(ana.scope)).resolves.toEqual(['Inter'])
    await expect(listUnlinkedConnectedInstitutions(bia.scope)).resolves.toEqual([])
    // Connections the user ended are not missing an account.
    got(
      await adminDb()
        .from('bank_feed_items')
        .update({ item_status: 'DELETED', checked_at: '2026-11-26T09:00:00Z' })
        .eq('user_id', ana.id)
        .select('item_id'),
    )
    await expect(listUnlinkedConnectedInstitutions(ana.scope)).resolves.toEqual([])
  })

  it('lists the space connections with their health and the banks they feed', async () => {
    const checked = '2026-11-25T09:00:00.000Z'
    got(
      await adminDb()
        .from('bank_feed_items')
        .update({
          item_status: 'LOGIN_ERROR',
          error_code: 'INVALID_CREDENTIALS',
          checked_at: checked,
        })
        .eq('user_id', ana.id)
        .eq('item_id', 'item-1')
        .select('item_id'),
    )
    got(
      await adminDb()
        .from('bank_feed_items')
        .update({ item_status: 'UPDATED', checked_at: checked })
        .eq('user_id', bia.id)
        .select('item_id'),
    )
    const linked = await feedAccount(ana.scope, 'item-1', 'acc-1', [])
    const account = await bankAccount(ana.scope, 'Conta')
    got(
      await adminDb()
        .from('bank_feed_accounts')
        .update({ name: 'Inter Conta', account_id: account.id })
        .eq('id', linked.id)
        .select('id'),
    )
    got(
      await adminDb()
        .from('bank_feed_items')
        .update({ label: 'Nubank' })
        .eq('user_id', ana.id)
        .eq('item_id', 'item-2')
        .select('item_id'),
    )

    const connections = await listSpaceConnections(ana.scope)
    const sorted = [...connections].sort((a, b) =>
      (a.institution ?? '').localeCompare(b.institution ?? ''),
    )
    expect(sorted.map((c) => [c.institution, c.bankIds])).toEqual([
      ['Inter', [account.bank_id]],
      ['Nubank', []],
    ])
    expect(sorted[0]?.status).toMatchObject({
      itemStatus: 'LOGIN_ERROR',
      errorCode: 'INVALID_CREDENTIALS',
      checkedAt: checked,
    })
    expect(sorted[1]?.status).toMatchObject({ itemStatus: null, checkedAt: null })
    // Another space of the same user and another user see none of it.
    await expect(listSpaceConnections(work)).resolves.toEqual([])
    const theirs = await listSpaceConnections(bia.scope)
    expect(theirs).toHaveLength(1)
    expect(theirs[0]?.status.itemStatus).toBe('UPDATED')
  })
})
