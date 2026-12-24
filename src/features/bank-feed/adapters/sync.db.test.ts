import { dropSeededUsers, seedAuthUser, sql } from '@/db/local-sql'
import { requireEnv } from '@cbrl/env'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluggyItem } from '../core/pluggy'
import type { PluggyClient } from './pluggy.client'
import { handleSyncRequest, TOKEN_HEADER, tokenMatches } from './sync'

type Item = {
  userId: string
  itemId: string
  spaceId: string | null
  spaceSource: string | null
  suggestedSpaceName: string | null
  label: string | null
  itemStatus: string | null
  lastUpdatedAt: string | null
  nextSyncAt: string | null
  consentExpiresAt: string | null
  checkedAt: string | null
}
type Feed = { spaceId: string; holderType: string | null; holderKey: string | null }
type Txn = { externalId: string; amountCents: number; spaceId: string }

const TOKEN = 'a'.repeat(64)
/** The sync user of the current test, and its personal space. */
let ANA = ''
let anaSpace = ''
let env: Record<string, string> = {}

/** What the Edge runtime injects, plus the function's own secrets. */
const envFor = (userId: string): Record<string, string> => ({
  PLUGGY_CLIENT_ID: 'id',
  PLUGGY_CLIENT_SECRET: 'secret',
  PLUGGY_ITEM_IDS: 'item-ok, item-busy',
  FLUXI_SYNC_USER_ID: userId,
  SUPABASE_URL: requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: requireEnv('SUPABASE_SECRET_KEY') }),
  FLUXI_SYNC_TOKEN: TOKEN,
  FLUXI_HOLDER_KEY_SECRET: 'k'.repeat(64),
})

type FakeAccount = { id: string; name: string; taxNumber?: string; owner?: string }
type FakeItem = {
  status?: string
  /** Extra `items-retrieve` fields (health, error, dates). */
  item?: Partial<PluggyItem>
  accounts?: FakeAccount[]
  identity?: { companyName?: string | null; documentType?: string | null } | null
}

const PF = '123.456.789-09'
const PJ = '12.345.678/0001-90'

/** Per-item Pluggy fixtures; items not listed are one plain account of unknown holder. */
let fixtures: Record<string, FakeItem> = {}

const pluggy: PluggyClient = {
  getItem: (id) =>
    Promise.resolve({
      id,
      status: fixtures[id]?.status ?? (id === 'item-busy' ? 'UPDATING' : 'UPDATED'),
      connector: { name: 'MeuPluggy' },
      ...fixtures[id]?.item,
    }),
  listAccounts: (itemId) =>
    Promise.resolve(
      (fixtures[itemId]?.accounts ?? [{ id: 'acc-1', name: 'Inter Conta' }]).map((a) => ({
        id: `${itemId}-${a.id}`,
        itemId,
        type: 'BANK' as const,
        subtype: 'CHECKING_ACCOUNT',
        name: a.name,
        balance: 10,
        currencyCode: 'BRL',
        taxNumber: a.taxNumber ?? null,
        owner: a.owner ?? null,
      })),
    ),
  getIdentity: (itemId) => Promise.resolve(fixtures[itemId]?.identity ?? null),
  listTransactions: (accountId) =>
    Promise.resolve([
      {
        id: `${accountId}-t1`,
        accountId,
        description: 'Café',
        amount: 5,
        date: '2026-11-01T00:00:00.000Z',
        type: 'DEBIT',
        status: 'PENDING',
      },
      {
        id: `${accountId}-t2`,
        accountId,
        description: 'Pix',
        amount: 50,
        date: '2026-11-03',
        type: 'CREDIT',
      },
    ]),
}

const call = (init: RequestInit = {}, rawEnv: Record<string, string> = env) => {
  const log = vi.fn<(line: string) => void>()
  const response = handleSyncRequest(new Request('http://fn/pluggy-sync', init), rawEnv, {
    log,
    createPluggy: () => Promise.resolve(pluggy),
    now: () => new Date('2026-11-25T12:00:00Z'),
  })
  return { response, log }
}

type ItemSeed = {
  userId: string
  itemId: string
  spaceId?: string
  spaceSource?: string
  label?: string
}

/** Seeds `bank_feed_items` rows as the owner. */
async function insertItems(items: ItemSeed | ItemSeed[]): Promise<void> {
  for (const i of Array.isArray(items) ? items : [items]) {
    await sql`
      insert into bank_feed_items (user_id, item_id, space_id, space_source, label)
      values (${i.userId}, ${i.itemId}, ${i.spaceId ?? null}, ${i.spaceSource ?? null},
        ${i.label ?? null})`
  }
}

const authed = { method: 'POST', headers: { [TOKEN_HEADER]: TOKEN } }

describe('pluggy-sync handler (Data API)', () => {
  beforeEach(async () => {
    const ana = await seedAuthUser('ana')
    ANA = ana.userId
    anaSpace = ana.spaceId
    env = envFor(ANA)
    fixtures = {}
  })
  afterAll(async () => {
    await dropSeededUsers()
  })

  it('compares tokens exactly', async () => {
    expect(await tokenMatches(TOKEN, TOKEN)).toBe(true)
    expect(await tokenMatches(`${TOKEN}x`, TOKEN)).toBe(false)
    expect(await tokenMatches(null, TOKEN)).toBe(false)
    expect(await tokenMatches('', '')).toBe(false)
  })

  it('rejects calls without the right token, whatever the config', async () => {
    expect((await call({ method: 'POST' }).response).status).toBe(401)
    expect(
      (await call({ method: 'POST', headers: { [TOKEN_HEADER]: 'b'.repeat(64) } }).response).status,
    ).toBe(401)
    const weak = call(
      { method: 'POST', headers: { [TOKEN_HEADER]: 'short' } },
      { ...env, FLUXI_SYNC_TOKEN: 'short' },
    )
    expect((await weak.response).status).toBe(401)
    expect(weak.log).toHaveBeenCalledWith(expect.stringContaining('FLUXI_SYNC_TOKEN'))
    expect((await call({ headers: { [TOKEN_HEADER]: TOKEN } }).response).status).toBe(405)
    const broken = call(authed, { ...env, FLUXI_SYNC_USER_ID: 'nope' })
    expect((await broken.response).status).toBe(500)
  })

  it('records new items as unassigned and stores nothing of them', async () => {
    const res = await call(authed).response
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      accounts: [],
      skipped: [],
      unassigned: [
        { item: 1, institution: 'Inter', company: false },
        { item: 2, institution: 'Inter', company: false },
      ],
      routed: [],
      ledger: {
        removed: 0,
        transfers: 0,
        created: 0,
        updated: 0,
        anchored: 0,
        split: 0,
        categorized: 0,
        named: 0,
      },
    })
    const items = await sql<Item>`select * from bank_feed_items where user_id = ${ANA}`
    expect(items.map((i) => [i.itemId, i.spaceId, i.label]).sort()).toEqual([
      ['item-busy', null, 'Inter'],
      ['item-ok', null, 'Inter'],
    ])
    expect(await sql<Feed>`select * from bank_feed_accounts where user_id = ${ANA}`).toHaveLength(0)
    expect(await sql<Txn>`select * from bank_transactions where user_id = ${ANA}`).toHaveLength(0)
  })

  it('syncs ready items with the secret key, skips the rest and logs aggregates only', async () => {
    const spaceId = anaSpace
    await insertItems([
      { userId: ANA, itemId: 'item-ok', spaceId, spaceSource: 'manual' },
      { userId: ANA, itemId: 'item-busy', spaceId, spaceSource: 'manual' },
    ])
    const { response, log } = call(authed)
    const res = await response
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      accounts: [
        {
          item: 1,
          institution: 'Inter',
          type: 'BANK',
          subtype: 'CHECKING_ACCOUNT',
          transactions: 2,
          pending: 1,
          removed: 0,
          from: '2026-11-01',
          to: '2026-11-03',
        },
      ],
      skipped: [{ item: 2, institution: 'Inter', status: 'UPDATING' }],
      unassigned: [],
      routed: [],
      // The feed account with movement is auto-linked (a new "Inter" account)
      // and its transactions materialized, all through the bank_sync_* functions.
      ledger: {
        removed: 0,
        transfers: 0,
        created: 2,
        updated: 0,
        anchored: 1,
        split: 0,
        categorized: 0,
        named: 0,
      },
    })
    const rows = await sql<Txn>`select * from bank_transactions where user_id = ${ANA}`
    expect(rows.every((r) => r.spaceId === spaceId)).toBe(true)
    expect(rows.map((r) => [r.externalId, r.amountCents]).sort()).toEqual([
      ['item-ok-acc-1-t1', -500],
      ['item-ok-acc-1-t2', 5000],
    ])
    const logged = log.mock.calls.map(([line]) => line).join('\n')
    expect(logged).not.toMatch(/Café|Pix|secret|a{64}/)
  })

  it('records the health of every item, skipped and unassigned ones included, for the sync user only', async () => {
    const BIA = (await seedAuthUser('bia')).userId
    await insertItems({ userId: BIA, itemId: 'item-busy', label: 'Bia' })
    const spaceId = anaSpace
    await insertItems({ userId: ANA, itemId: 'item-busy', spaceId, spaceSource: 'manual' })
    fixtures = {
      'item-ok': {
        status: 'LOGIN_ERROR',
        item: {
          executionStatus: 'INVALID_CREDENTIALS',
          error: { code: 'INVALID_CREDENTIALS' },
          lastUpdatedAt: '2026-11-20T09:02:00.000Z',
          consentExpiresAt: '2027-05-01T00:00:00.000Z',
          connector: { name: 'MeuPluggy', health: { status: 'UNSTABLE' } },
        },
      },
      'item-busy': {
        status: 'UPDATING',
        item: { nextAutoSyncAt: '2026-11-26T09:00:00.000Z' },
      },
    }
    const res = await call(authed).response
    expect(res.status).toBe(200)
    const rows = await sql<Item>`
      select * from bank_feed_items where user_id = any(${[ANA, BIA]}::uuid[])`
    const of = (userId: string, itemId: string) =>
      rows.find((r) => r.userId === userId && r.itemId === itemId)
    // Unassigned: nothing synced, but its health is on record.
    expect(of(ANA, 'item-ok')).toMatchObject({
      spaceId: null,
      itemStatus: 'LOGIN_ERROR',
      executionStatus: 'INVALID_CREDENTIALS',
      errorCode: 'INVALID_CREDENTIALS',
      institutionHealth: 'UNSTABLE',
    })
    const at = (value: unknown) =>
      typeof value === 'string' ? new Date(value).toISOString() : null
    expect(at(of(ANA, 'item-ok')?.lastUpdatedAt)).toBe('2026-11-20T09:02:00.000Z')
    expect(at(of(ANA, 'item-ok')?.consentExpiresAt)).toBe('2027-05-01T00:00:00.000Z')
    expect(of(ANA, 'item-ok')?.checkedAt).toEqual(expect.any(String))
    // Skipped (not UPDATED yet): recorded before skipping.
    expect(of(ANA, 'item-busy')).toMatchObject({
      spaceId,
      itemStatus: 'UPDATING',
      errorCode: null,
    })
    expect(at(of(ANA, 'item-busy')?.nextSyncAt)).toBe('2026-11-26T09:00:00.000Z')
    expect(of(ANA, 'item-busy')?.checkedAt).toEqual(expect.any(String))
    // Another user's row with the same item id is never touched.
    expect(of(BIA, 'item-busy')).toMatchObject({ itemStatus: null, checkedAt: null, label: 'Bia' })
  })

  it('routes a connection held only by persons to the personal space (auto)', async () => {
    fixtures = { 'item-ok': { accounts: [{ id: 'a', name: 'Nubank', taxNumber: PF }] } }
    const spaceId = anaSpace
    const res = await call(authed, { ...env, PLUGGY_ITEM_IDS: 'item-ok' }).response
    expect(await res.json()).toMatchObject({
      routed: [{ item: 1, institution: 'Nubank', holder: 'person' }],
      unassigned: [],
    })
    const [item] = await sql<Item>`select * from bank_feed_items where user_id = ${ANA}`
    expect(item).toMatchObject({ spaceId, spaceSource: 'auto', suggestedSpaceName: null })
    const [feed] = await sql<Feed>`select * from bank_feed_accounts where user_id = ${ANA}`
    expect(feed).toMatchObject({ spaceId, holderType: 'person', holderKey: null })
  })

  it('leaves an unknown company unassigned with a suggested space name', async () => {
    fixtures = {
      'item-a': {
        accounts: [{ id: 'a', name: 'Nubank', taxNumber: PJ, owner: 'Dona Ltda' }],
        identity: { companyName: '  ACME Comércio Ltda ', documentType: 'CNPJ' },
      },
      'item-b': { accounts: [{ id: 'a', name: 'Nubank', taxNumber: PJ, owner: 'Dona Ltda' }] },
      'item-c': { accounts: [{ id: 'a', name: 'Inter Conta', taxNumber: '12345678000190' }] },
    }
    const { response, log } = call(authed, { ...env, PLUGGY_ITEM_IDS: 'item-a,item-b,item-c' })
    expect(await (await response).json()).toMatchObject({
      routed: [],
      unassigned: [
        { item: 1, institution: 'Nubank Empresas', company: true },
        { item: 2, institution: 'Nubank Empresas', company: true },
        { item: 3, institution: 'Inter Empresas', company: true },
      ],
    })
    const items = await sql<Item>`select * from bank_feed_items where user_id = ${ANA}`
    expect(
      items.map((i) => [i.itemId, i.spaceId, i.spaceSource, i.suggestedSpaceName]).sort(),
    ).toEqual([
      ['item-a', null, null, 'ACME Comércio Ltda'],
      ['item-b', null, null, 'Dona Ltda'],
      ['item-c', null, null, 'Inter Empresas'],
    ])
    expect(await sql<Feed>`select * from bank_feed_accounts where user_id = ${ANA}`).toHaveLength(0)
    expect(log.mock.calls.join('\n')).not.toMatch(/12\.?345|ACME|Dona/)
  })

  it('routes a company to the space already holding the same company (auto)', async () => {
    const [work] = await sql<{ id: string }>`
      insert into spaces (user_id, name, kind) values (${ANA}, 'Loja', 'business') returning id`
    fixtures = {
      'item-1': { accounts: [{ id: 'a', name: 'Nubank', taxNumber: PJ }] },
      'item-2': { accounts: [{ id: 'a', name: 'Inter Conta', taxNumber: '12345678000190' }] },
      'item-3': { accounts: [{ id: 'a', name: 'Itaú', taxNumber: '98.765.432/0001-10' }] },
    }
    await insertItems({ userId: ANA, itemId: 'item-1', spaceId: work!.id, spaceSource: 'manual' })
    await (await call(authed, { ...env, PLUGGY_ITEM_IDS: 'item-1' }).response).json()
    const [stored] = await sql<Feed>`select * from bank_feed_accounts where user_id = ${ANA}`
    expect(stored?.holderType).toBe('company')
    expect(stored?.holderKey).toMatch(/^[0-9a-f]{64}$/)
    // The document itself is nowhere in the row.
    expect(JSON.stringify(stored)).not.toMatch(/12345678|0001/)

    const res = await call(authed, { ...env, PLUGGY_ITEM_IDS: 'item-2,item-3' }).response
    expect(await res.json()).toMatchObject({
      routed: [{ item: 1, institution: 'Inter Empresas', holder: 'company' }],
      unassigned: [{ item: 2, institution: 'Itaú Empresas', company: true }],
    })
    const items = await sql<Item>`select * from bank_feed_items where user_id = ${ANA}`
    expect(items.find((i) => i.itemId === 'item-2')).toMatchObject({
      spaceId: work!.id,
      spaceSource: 'auto',
    })
  })

  it('never overrides a manual choice, pausing included', async () => {
    fixtures = {
      'item-1': { accounts: [{ id: 'a', name: 'Nubank', taxNumber: PF }] },
      'item-2': { accounts: [{ id: 'a', name: 'Nubank', taxNumber: PJ }] },
    }
    await insertItems([
      { userId: ANA, itemId: 'item-1', spaceSource: 'manual' },
      { userId: ANA, itemId: 'item-2', spaceSource: 'manual' },
    ])
    const res = await call(authed, { ...env, PLUGGY_ITEM_IDS: 'item-1,item-2' }).response
    expect(await res.json()).toMatchObject({ routed: [], accounts: [] })
    const items = await sql<Item>`select * from bank_feed_items where user_id = ${ANA}`
    expect(items.every((i) => i.spaceId === null && i.suggestedSpaceName === null)).toBe(true)
  })

  it('stores no holder key (and warns) without the secret', async () => {
    fixtures = { 'item-1': { accounts: [{ id: 'a', name: 'Nubank', taxNumber: PJ }] } }
    const personal = { spaceId: anaSpace }
    await insertItems({
      userId: ANA,
      itemId: 'item-1',
      spaceId: personal.spaceId,
      spaceSource: 'manual',
    })
    const { FLUXI_HOLDER_KEY_SECRET: _secret, ...rest } = env
    const { response, log } = call(authed, { ...rest, PLUGGY_ITEM_IDS: 'item-1' })
    expect((await response).status).toBe(200)
    const [stored] = await sql<Feed>`select * from bank_feed_accounts where user_id = ${ANA}`
    expect(stored).toMatchObject({ holderType: 'company', holderKey: null })
    expect(log).toHaveBeenCalledWith(expect.stringContaining('FLUXI_HOLDER_KEY_SECRET missing'))
  })

  /** A run of ANA's, as `start_bank_refresh` leaves it. */
  async function openRun(): Promise<string> {
    const [row] = await sql<{ id: string }>`
      insert into private.bank_refresh_runs (user_id) values (${ANA}) returning id`
    if (row === undefined) throw new Error('no run')
    return row.id
  }
  const runOf = async (id: string) =>
    (
      await sql<{ ok: boolean | null; created: number }>`
        select ok, created from private.bank_refresh_runs where id = ${id}`
    )[0]

  it('reads the recent days, the whole window when asked for it', async () => {
    await insertItems({ userId: ANA, itemId: 'item-ok', spaceId: anaSpace, spaceSource: 'manual' })
    const listTransactions = vi.spyOn(pluggy, 'listTransactions')
    await call(authed).response
    expect(listTransactions).toHaveBeenLastCalledWith('item-ok-acc-1', '2026-10-21')
    await call({ ...authed, body: JSON.stringify({ full: true }) }).response
    expect(listTransactions).toHaveBeenLastCalledWith('item-ok-acc-1', undefined)
    listTransactions.mockRestore()
  })

  it('closes the manual run it was called for, whether it worked or not', async () => {
    const good = await openRun()
    const res = await call({ ...authed, body: JSON.stringify({ run_id: good }) }).response
    expect(res.status).toBe(200)
    expect(await runOf(good)).toEqual({ ok: true, created: 0 })
    const bad = await openRun()
    const failed = await handleSyncRequest(
      new Request('http://fn', { ...authed, body: JSON.stringify({ run_id: bad }) }),
      env,
      { log: vi.fn(), createPluggy: () => Promise.reject(new Error('down')) },
    )
    expect(failed.status).toBe(500)
    expect(await runOf(bad)).toEqual({ ok: false, created: 0 })
  })

  it('moves the last sync time forward even when the bank sent nothing new', async () => {
    await insertItems({ userId: ANA, itemId: 'item-ok', spaceId: anaSpace, spaceSource: 'manual' })
    const checked = async () => {
      const [row] = await sql<{ at: string }>`
        select checked_at::text as at from bank_feed_items
        where user_id = ${ANA} and item_id = 'item-ok'`
      return row?.at ?? ''
    }
    await call(authed).response
    const first = await checked()
    const run = await openRun()
    await call({ ...authed, body: JSON.stringify({ run_id: run }) }).response
    expect(await runOf(run)).toEqual({ ok: true, created: 0 })
    const second = await checked()
    expect(first).not.toBe('')
    expect(second > first).toBe(true)
  })

  it('answers 500 without details when the sync fails', async () => {
    const log = vi.fn<(line: string) => void>()
    const res = await handleSyncRequest(new Request('http://fn', authed), env, {
      log,
      createPluggy: () => Promise.reject(new Error('pluggy POST /auth → 401')),
    })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ ok: false, error: 'sync failed' })
  })
})
