import { sql } from '@/db/local-sql'
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import { ADMIN_CLIENT, type AgentAccess } from '@/features/agents/core/access'
import { requireEnv } from '@cbrl/env'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { handleMcpRequest } from './server'
import { AGENT_CALLBACK, askForAccess, authenticatorCode } from './test-agent'

/**
 * The MCP server against the local stack, as an agent meets it: an OAuth client
 * that registers itself, a person who allows it, and its real token.
 */

// As in the bundle of the function: the database is the one of the call.
vi.mock('@/lib/db', () => import('./database'))

const BASE = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
const PUBLISHABLE_KEY = requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY')
const NOW = new Date('2026-12-15T15:00:00Z')
const ADMIN = '/mcp/admin'
const background = vi.fn<(work: Promise<unknown>) => void>()
const log = vi.fn<(line: string) => void>()

const env = (ownerId: string) => ({
  SUPABASE_URL: BASE,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SECRET_KEY,
  SUPABASE_ANON_KEY: PUBLISHABLE_KEY,
  FLUXI_SYNC_USER_ID: ownerId,
  FLUXI_SYNC_TOKEN: '',
})

type Agent = { token: string; clientId: string; ownerId: string; path: string }

const sessionOf = async ({ db }: TestUser) =>
  (await db.auth.getSession()).data.session?.access_token ?? ''

/** What the consent page asks, where `ownerId` runs Fluxi. */
async function consent(user: TestUser, body: object, ownerId = user.id, token?: string) {
  const request = new Request('http://localhost/mcp/consent', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token ?? (await sessionOf(user))}` },
    body: JSON.stringify(body),
  })
  return handleMcpRequest(request, env(ownerId), { log, background })
}

/** The person sets an authenticator up and types its code. */
async function confirmWithCode({ db }: TestUser) {
  const { data } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Test' })
  if (data === null) throw new Error('no factor')
  const code = authenticatorCode(data.totp.secret)
  expect((await db.auth.mfa.challengeAndVerify({ factorId: data.id, code })).error).toBeNull()
}

const adminClients: string[] = []

/** The client of the system's server, made by hand as in the panel. */
async function makeAdminClient(): Promise<string> {
  const { data, error } = await adminDb().auth.admin.oauth.createClient({
    client_name: ADMIN_CLIENT,
    redirect_uris: [AGENT_CALLBACK],
    token_endpoint_auth_method: 'none',
  })
  if (error) throw error
  adminClients.push(data.client_id)
  return data.client_id
}
afterAll(async () => {
  for (const id of adminClients) await adminDb().auth.admin.oauth.deleteClient(id)
})

/** The whole way in: registration, consent, code, token. */
async function connect(
  user: TestUser,
  access: AgentAccess | null,
  ownerId = user.id,
): Promise<Agent> {
  const made = access === 'operate' ? await makeAdminClient() : undefined
  const asking = await askForAccess(BASE, 'Test agent', made)
  const { clientId, authorizationId } = asking
  await user.db.auth.oauth.getAuthorizationDetails(authorizationId)
  if (access !== null) {
    const allowed = await consent(
      user,
      { ask: 'allow', clientId, name: 'Test agent', access },
      ownerId,
    )
    expect(allowed.status).toBe(200)
  }
  const { data } = await user.db.auth.oauth.approveAuthorization(authorizationId, {
    skipBrowserRedirect: true,
  })
  return {
    path: access === 'operate' ? ADMIN : '/mcp',
    clientId,
    ownerId,
    token: await asking.token(data?.redirect_url ?? ''),
  }
}

function send(
  token: string | null,
  method: string,
  params: object,
  { ownerId, path = '/mcp' }: { ownerId: string; path?: string } = { ownerId: ana.id },
) {
  const request = new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return handleMcpRequest(request, env(ownerId), { log, background, now: () => NOW })
}

const answerSchema = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ text: z.string() })).optional(),
    tools: z.array(z.object({ name: z.string() })).optional(),
  }),
})

async function ask(agent: Agent, method: string, params: object) {
  const body = await (await send(agent.token, method, params, agent)).text()
  const data = body.startsWith('{') ? body : (/^data: (.*)$/m.exec(body)?.[1] ?? '')
  return answerSchema.parse(JSON.parse(data)).result
}

/** What a tool answers; a refusal is thrown with its message. */
async function call(agent: Agent, name: string, args: object = {}) {
  const { isError, content } = await ask(agent, 'tools/call', { name, arguments: args })
  const text = content?.[0]?.text ?? ''
  if (isError === true) throw new Error(text)
  return z.record(z.string(), z.unknown()).parse(JSON.parse(text))
}

const toolNames = async (agent: Agent) =>
  ((await ask(agent, 'tools/list', {})).tools ?? []).map((t) => t.name)

const made = z.object({
  created: z.string(),
  undo: z.string(),
  transaction: z.record(z.string(), z.unknown()),
})
const listed = z.object({
  found: z.number(),
  transactions: z.array(
    z.object({
      id: z.string(),
      occurrence: z.string(),
      date: z.string(),
      description: z.string(),
      amount: z.number(),
      status: z.string(),
      category: z.string().nullable(),
      budget_group: z.string().nullable(),
    }),
  ),
})

type Person = TestUser & { accountId: string }

/** Someone with one account, "Banco Um · Corrente". */
async function withAccount(name: string, openingCents = 100_000): Promise<Person> {
  const user = await signUp(name)
  const own = { user_id: user.id, space_id: user.scope.spaceId }
  const [bankId, accountId] = [randomUUID(), randomUUID()]
  await user.db
    .from('banks')
    .insert({ ...own, id: bankId, name: 'Banco Um' })
    .throwOnError()
  await user.db
    .from('accounts')
    .insert({
      ...own,
      id: accountId,
      bank_id: bankId,
      name: 'Corrente',
      type: 'checking',
      opening_balance_cents: openingCents,
    })
    .throwOnError()
  return { ...user, accountId }
}

/** Makes `entryId` a transaction of the bank, as the sync leaves it. */
async function fromBank({ id, scope, accountId }: Person, entryId: string) {
  const db = adminDb()
  const own = { user_id: id, space_id: scope.spaceId }
  const [item, feed, transaction] = [randomUUID(), randomUUID(), randomUUID()]
  const synced = { synced_at: NOW.toISOString() }
  await db.from('bank_feed_items').insert({ user_id: id, item_id: item }).throwOnError()
  await db
    .from('bank_feed_accounts')
    .insert({
      ...own,
      ...synced,
      id: feed,
      source: 'pluggy',
      item_id: item,
      external_id: feed,
      institution: 'Banco Um',
      name: 'Corrente',
      type: 'BANK',
      subtype: 'CHECKING_ACCOUNT',
      balance_cents: 0,
      account_id: accountId,
      mapping_source: 'manual',
    })
    .throwOnError()
  await db
    .from('bank_transactions')
    .insert({
      ...own,
      ...synced,
      id: transaction,
      feed_account_id: feed,
      external_id: transaction,
      date: expense.date,
      amount_cents: -8_050,
      description: 'Aluguel',
      status: 'POSTED',
    })
    .throwOnError()
  await db
    .from('bank_entry_links')
    .insert({ ...own, bank_transaction_id: transaction, entry_id: entryId })
    .throwOnError()
}

let ana: TestUser
let bia: TestUser
let reader: Agent
let writer: Agent
let stranger: Agent
let admin: Agent

beforeAll(async () => {
  ;[ana, bia] = await Promise.all([withAccount('agents-ana'), withAccount('agents-bia')])
  reader = await connect(ana, 'read')
  writer = await connect(ana, 'write')
  // Ana runs Fluxi; Bia is anyone else.
  stranger = await connect(bia, 'write', ana.id)
  const operate = { ask: 'allow', clientId: 'any', name: 'A', access: 'operate' }
  expect((await consent(ana, operate)).status).toBe(403)
  await confirmWithCode(ana)
  admin = await connect(ana, 'operate')
})

const expense = {
  type: 'expense',
  amount: 80.5,
  description: 'Mercado do bairro',
  date: '2026-12-10',
  account: 'corrente',
}

describe('the door', () => {
  it('tells who has no token where to get one', async () => {
    const refused = await send(null, 'tools/list', {})
    expect(refused.status).toBe(401)
    expect(refused.headers.get('WWW-Authenticate')).toContain(
      '/functions/v1/mcp/.well-known/oauth-protected-resource',
    )
    const metadata = await handleMcpRequest(
      new Request('http://localhost/mcp/.well-known/oauth-protected-resource'),
      env(ana.id),
      { log, background },
    )
    expect(await metadata.json()).toMatchObject({
      resource: `${BASE}/functions/v1/mcp`,
      authorization_servers: [`${BASE}/functions/v1/mcp`],
    })
  })

  it('tells a known app which client it is, and registers no one', async () => {
    const at = (path: string, init?: RequestInit) =>
      handleMcpRequest(new Request(`http://localhost${path}`, init), env(ana.id), {
        log,
        background,
      })
    const resource = `${BASE}/functions/v1/mcp`
    const issuer = await at('/mcp/.well-known/openid-configuration')
    expect(await issuer.json()).toMatchObject({
      issuer: resource,
      registration_endpoint: `${resource}/register`,
      authorization_endpoint: `${BASE}/auth/v1/oauth/authorize`,
      token_endpoint: `${BASE}/auth/v1/oauth/token`,
    })
    const { oauth } = adminDb().auth.admin
    const known = `https://claude.test/${randomUUID()}`
    const existing = (await oauth.listClients({ perPage: 100 })).data?.clients ?? []
    const before = existing.find((c) => c.client_name === 'Fluxi')
    const client =
      before ??
      (
        await oauth.createClient({
          client_name: 'Fluxi',
          redirect_uris: [known],
          token_endpoint_auth_method: 'none',
        })
      ).data
    const ask = (uri: string, door = '/mcp') =>
      at(`${door}/register`, { method: 'POST', body: JSON.stringify({ redirect_uris: [uri] }) })
    const uri = client?.redirect_uris[0] ?? ''
    try {
      const told = await ask(uri)
      expect(told.status).toBe(201)
      expect(await told.json()).toMatchObject({ client_id: client?.client_id })
      expect((await ask('https://stranger.test/callback')).status).toBe(400)
      expect((await ask(uri, ADMIN)).status).toBe(400)
      expect((await at('/mcp/register', { method: 'POST', body: '{}' })).status).toBe(400)
    } finally {
      if (before === undefined && client) await oauth.deleteClient(client.client_id)
    }
  })

  it('is not for a session of the app, nor for an agent the person did not allow', async () => {
    expect((await send(await sessionOf(ana), 'tools/list', {})).status).toBe(401)
    expect((await send('not-a-token', 'tools/list', {})).status).toBe(401)
    const unallowed = await connect(ana, null)
    expect((await send(unallowed.token, 'tools/list', {})).status).toBe(401)
  })

  it('shows each one only the tools they may use', async () => {
    const [reads, writes] = await Promise.all([toolNames(reader), toolNames(writer)])
    expect(reads).toHaveLength(9)
    expect(reads).not.toContain('create_transaction')
    expect(writes).toContain('create_transaction')
    expect(writes).toHaveLength(14)
    expect((await toolNames(admin)).sort()).toEqual([
      'people_connections',
      'quality_report',
      'sync_now',
      'system_health',
    ])
  })

  it('opens each server only to who was allowed for it', async () => {
    const at = (agent: Agent, path: string) =>
      send(agent.token, 'tools/list', {}, { ownerId: ana.id, path }).then((r) => r.status)
    expect(await at(writer, ADMIN)).toBe(403)
    expect(await at(admin, '/mcp')).toBe(403)
    const refused = await send(null, 'tools/list', {}, { ownerId: ana.id, path: ADMIN })
    expect(refused.headers.get('WWW-Authenticate')).toContain(
      '/functions/v1/mcp/admin/.well-known/oauth-protected-resource',
    )
    const metadata = await handleMcpRequest(
      new Request(`http://localhost${ADMIN}/.well-known/oauth-protected-resource`),
      env(ana.id),
      { log, background },
    )
    expect(await metadata.json()).toMatchObject({ resource: `${BASE}/functions/v1/mcp/admin` })
  })

  it('lets no client into the server it is not for, whatever is asked', async () => {
    const allow = (clientId: string, access: AgentAccess) =>
      consent(ana, { ask: 'allow', clientId, name: 'A', access }).then((r) => r.status)
    expect(await allow(reader.clientId, 'operate')).toBe(404)
    expect(await allow(admin.clientId, 'write')).toBe(404)
    // One that names itself after the system's is still a stranger.
    const posing = await askForAccess(BASE, ADMIN_CLIENT)
    expect(await allow(posing.clientId, 'operate')).toBe(404)
    expect(await toolNames(reader)).not.toContain('system_health')
  })

  it('opens the system only to who runs Fluxi', async () => {
    const system = { ownerId: ana.id, path: ADMIN }
    expect((await send(stranger.token, 'tools/list', {}, system)).status).toBe(403)
    expect((await consent(bia, { ask: 'owner' }, ana.id)).status).toBe(404)
    await confirmWithCode(bia)
    const operate = { ask: 'allow', clientId: admin.clientId, name: 'A', access: 'operate' }
    expect((await consent(bia, operate, ana.id)).status).toBe(404)
    // Nor does the agent of who runs it serve anyone else.
    expect((await send(admin.token, 'tools/list', {}, { ...system, ownerId: bia.id })).status).toBe(
      403,
    )
    const allow = { ask: 'allow', clientId: reader.clientId, name: 'A', access: 'write' }
    expect((await consent(ana, { ask: 'owner' })).status).toBe(200)
    expect((await consent(ana, { ask: 'other' })).status).toBe(400)
    // Nor does an agent raise its own access.
    expect((await consent(ana, allow, ana.id, reader.token)).status).toBe(404)
  })

  it('leaves the token useless outside a call', async () => {
    const direct = await fetch(`${BASE}/rest/v1/entries?select=id`, {
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${writer.token}`,
      },
    })
    expect(direct.status).toBe(403)
  })

  it('stops at once when the person disconnects it', async () => {
    const gone = await connect(ana, 'read')
    // As the runbook does, in the panel.
    expect((await adminDb().auth.admin.oauth.deleteClient(gone.clientId)).error).toBeNull()
    expect((await send(gone.token, 'tools/list', {})).status).toBe(401)
  })

  it('is listed and disconnected by its own person only', async () => {
    const agent = await connect(bia, 'read', ana.id)
    const status = () => send(agent.token, 'tools/list', {}, agent).then((r) => r.status)
    const names = async ({ db }: TestUser) =>
      (await db.rpc('own_agents').throwOnError()).data.map((a) => a.client_id)
    expect(await names(bia)).toEqual([stranger.clientId, agent.clientId])
    expect(await names(ana)).not.toContain(agent.clientId)

    await ana.db.rpc('disconnect_agent', { p_client: agent.clientId }).throwOnError()
    expect(await status()).toBe(200)
    await bia.db.rpc('disconnect_agent', { p_client: agent.clientId }).throwOnError()
    expect(await status()).toBe(401)
    expect((await adminDb().auth.getUser(agent.token)).error).not.toBeNull()
    expect(await names(bia)).toEqual([stranger.clientId])
    const { data } = await bia.db.auth.oauth.listGrants()
    expect(data?.map((grant) => grant.client.id)).not.toContain(agent.clientId)
  })

  it('runs out, and then asks the person again', async () => {
    const old = await connect(ana, 'read')
    await sql`UPDATE private.agent_grants SET expires_at = now() WHERE client_id = ${old.clientId}`
    expect((await send(old.token, 'tools/list', {})).status).toBe(401)
    expect((await adminDb().auth.getUser(old.token)).error).not.toBeNull()
    const { data } = await ana.db.auth.oauth.listGrants()
    expect(data?.map((grant) => grant.client.id)).not.toContain(old.clientId)
    expect(data?.map((grant) => grant.client.id)).toContain(reader.clientId)
  })
})

describe('what it answers', () => {
  it('answers every question, each from its own person', async () => {
    await call(writer, 'create_transaction', expense)
    for (const name of await toolNames(reader)) {
      expect(await call(reader, name), name).toMatchObject({ space: 'Pessoal' })
    }
    expect(await call(reader, 'get_overview')).toMatchObject({ balance_today: 919.5 })
    expect(await call(stranger, 'get_overview')).toMatchObject({ balance_today: 1000 })
    expect(await call(stranger, 'list_transactions', { text: 'mercado' })).toMatchObject({
      found: 0,
    })
  })

  it('changes nothing of anyone else', async () => {
    const { created } = made.parse(
      await call(writer, 'create_transaction', { ...expense, description: 'Só da Ana' }),
    )
    const target = { id: created, occurrence: '2026-12', apply_to: 'all' }
    await expect(call(stranger, 'update_transaction', { ...target, amount: 1 })).rejects.toThrow()
    await expect(
      call(stranger, 'delete_transaction', { ...target, confirm: true }),
    ).rejects.toThrow()
    const { undo } = await call(writer, 'delete_transaction', { ...target, confirm: true })
    expect(undo).toBeTypeOf('string')
  })

  it('says what to choose from instead of guessing', async () => {
    await expect(call(reader, 'list_transactions', { account: 'poupança' })).rejects.toThrow(
      'Banco Um · Corrente',
    )
    await expect(call(reader, 'get_overview', { space: 'Loja' })).rejects.toThrow('Pessoal')
  })
})

describe('what it says of the month and of the banks', () => {
  it('accounts for every cent of the net, and for the first and the worst day short', async () => {
    const cora = await withAccount('agents-cora', 1_000)
    const agent = await connect(cora, 'write')
    const add = (fields: object) =>
      call(agent, 'create_transaction', { ...expense, paid: false, ...fields })
    await add({ type: 'income', amount: 50, category: 'Salário', date: '2026-12-16' })
    await add({ type: 'income', amount: 30, category: 'Renda fixa', date: '2026-12-16' })
    await add({ type: 'income', amount: 7, date: '2026-12-16' })
    await add({ amount: 100, date: '2026-12-20' })
    await add({ amount: 40, date: '2027-01-10' })
    expect(await call(agent, 'get_overview')).toMatchObject({
      month: {
        income: 50,
        money_in_without_category: 7,
        other_money_in: 30,
        expenses: 100,
        net: -13,
      },
      will_go_negative: [
        { on: '2026-12-20', missing: 3, worst_on: '2027-01-10', worst_missing: 43 },
      ],
    })
  })

  it('tells the time where the person is', async () => {
    const zone = { time_zone: 'America/Manaus' }
    expect(await call(reader, 'check_connections', zone)).toMatchObject(zone)
    expect(await call(admin, 'people_connections', zone)).toMatchObject(zone)
    expect(await call(reader, 'check_connections')).toMatchObject({
      time_zone: 'America/Sao_Paulo',
    })
    await expect(call(reader, 'check_connections', { time_zone: 'Manaus' })).rejects.toThrow(
      'Fuso desconhecido',
    )
  })
})

describe('what it changes', () => {
  const find = async (text: string, more: object = {}) =>
    listed.parse(await call(writer, 'list_transactions', { text, ...more }))

  it('creates, edits, marks, deletes and undoes, as the app does', async () => {
    const { categories } = z
      .object({ categories: z.array(z.object({ id: z.string(), name: z.string() })) })
      .parse(await call(writer, 'list_references'))
    const category = categories.find((c) => c.name === 'Supermercado') ?? categories[0]
    const { created } = made.parse(
      await call(writer, 'create_transaction', {
        ...expense,
        description: 'Academia',
        date: '2026-12-20',
        repeats: 'monthly',
        category: category?.id,
      }),
    )
    const first = (await find('academia')).transactions.find((t) => t.date === '2026-12-20')
    expect(first).toMatchObject({ id: created, amount: -80.5, status: 'upcoming' })
    // The budget group the category suggests, as in the form.
    expect(first?.category).toContain(category?.name)

    await expect(call(writer, 'update_transaction', { id: created, amount: 90 })).rejects.toThrow(
      'occurrence',
    )
    await call(writer, 'update_transaction', {
      id: created,
      occurrence: '2027-01',
      apply_to: 'one',
      amount: 90,
    })
    const amounts = (await find('academia', { to: '2027-02-28' })).transactions.map((t) => t.amount)
    expect(amounts).toEqual([-80.5, -90, -80.5])

    await call(writer, 'set_paid', { id: created, occurrence: '2026-12', paid: true })
    expect((await find('academia', { to: '2026-12-31' })).transactions[0]?.status).toBe('paid')

    const preview = await call(writer, 'delete_transaction', {
      id: created,
      occurrence: '2026-12',
      apply_to: 'all',
    })
    expect(preview).toMatchObject({ deleted: false, would_delete: { description: 'Academia' } })
    expect((await find('academia')).found).toBeGreaterThan(0)
    const { undo } = await call(writer, 'delete_transaction', {
      id: created,
      occurrence: '2026-12',
      apply_to: 'all',
      confirm: true,
    })
    expect((await find('academia')).found).toBe(0)
    await call(writer, 'undo_change', { undo })
    expect((await find('academia')).found).toBeGreaterThan(0)
  })

  it('answers a write with the transaction as it was left', async () => {
    const { created, transaction } = made.parse(
      await call(writer, 'create_transaction', {
        ...expense,
        description: 'Streaming',
        account: 'corrente banco um',
        date: '2026-12-20',
        repeats: 'monthly',
        subscription: true,
      }),
    )
    expect(transaction).toMatchObject({
      id: created,
      account: 'Banco Um · Corrente',
      amount: -80.5,
      status: 'upcoming',
      repeats: 'monthly',
      subscription: true,
    })
    const one = { id: created, occurrence: '2026-12', amount: 70 }
    expect(await call(writer, 'update_transaction', one)).toMatchObject({
      updated: created,
      transaction: { occurrence: '2026-12', amount: -70 },
    })

    // From February on is another series: what goes on is the new one.
    const edited = await call(writer, 'update_transaction', {
      id: created,
      occurrence: '2027-02',
      apply_to: 'future',
      amount: 95,
    })
    expect(edited.updated).not.toBe(created)
    expect(edited).toMatchObject({
      transaction: { id: edited.updated, occurrence: '2027-02', amount: -95 },
    })
    const { transactions } = await find('streaming', { from: '2027-02-01', to: '2027-02-28' })
    expect(transactions.map((t) => t.id)).toEqual([edited.updated])
  })

  it('says a transaction of the bank repeats as soon as it is told to', async () => {
    const dora = await withAccount('agents-dora')
    const agent = await connect(dora, 'write')
    const { created } = made.parse(
      await call(agent, 'create_transaction', { ...expense, description: 'Aluguel' }),
    )
    await fromBank(dora, created)
    expect(
      await call(agent, 'update_transaction', { id: created, repeats: 'monthly' }),
    ).toMatchObject({ updated: created, transaction: { origin: 'bank', repeats: 'monthly' } })
  })

  it('only changes what its own person has', async () => {
    const [mine] = (await find('mercado')).transactions
    const other = await connect(bia, 'write')
    await expect(
      call(other, 'update_transaction', { id: mine?.id, description: 'x' }),
    ).rejects.toThrow('não encontrada')
  })

  it('cannot change anything in a call that only reads, not even the database would let it', async () => {
    const body = await (
      await send(reader.token, 'tools/call', { name: 'undo_change', arguments: { undo: 'x' } })
    ).text()
    expect(body).toContain('error')
    expect(body).not.toContain('undone')

    const nonce = await adminDb()
      .rpc('agent_call_start', {
        p_user: ana.id,
        p_client: reader.clientId,
        p_tool: 'get_overview',
        p_access: 'read',
      })
      .throwOnError()
    const inside = createClient(BASE, PUBLISHABLE_KEY, {
      accessToken: () => Promise.resolve(reader.token),
      global: { headers: { 'x-fluxi-call': nonce.data } },
    })
    expect((await inside.from('banks').select('name')).data).toEqual([{ name: 'Banco Um' }])
    const { error } = await inside.from('banks').update({ name: 'Outro' }).eq('user_id', ana.id)
    // read_only_sql_transaction
    expect(error?.code).toBe('25006')
    await adminDb().rpc('agent_call_end', { p_nonce: nonce.data, p_outcome: 'ok' }).throwOnError()
  })
})

describe('who runs Fluxi', () => {
  it('sees whether it works, and never what people have', async () => {
    const health = await call(admin, 'system_health')
    expect(health).toMatchObject({ database_limit_mb: 500 })
    expect(JSON.stringify(health)).toContain(ana.id)
    expect(health.agents_connected).toContainEqual(
      expect.objectContaining({ agent: 'Test agent', access: 'operate' }),
    )
    await ana.db
      .rpc('record_signup_origin', { p_channel: 'ai', p_source: 'chatgpt' })
      .throwOnError()
    const people = JSON.stringify(await call(admin, 'people_connections'))
    expect(people).toContain('chatgpt')
    expect(people).toContain(bia.id)
    expect(people).not.toContain('agents-bia')
    expect(people).not.toContain('Corrente')
    expect(await call(admin, 'sync_now')).toEqual({ started: true })
    await background.mock.calls[0]?.[0]
    expect(log).toHaveBeenCalledWith(expect.stringContaining('FLUXI_SYNC_TOKEN is not set'))
  })

  it('measures what is automatic in counts, with no one in them', async () => {
    const report = await call(admin, 'quality_report', { days: 30 })
    expect(report).toMatchObject({ days: 30, recurrences: {}, balances: {} })
    const said = JSON.stringify(report)
    for (const secret of [ana.id, bia.id, 'agents-', 'Mercado', 'Banco Um']) {
      expect(said).not.toContain(secret)
    }
  })

  it('leaves a trail of every call, without its content', async () => {
    const { data } = await adminDb().rpc('operator_agent_calls', { p_days: 1 }).throwOnError()
    const own = data.filter((row) => row.person === ana.id)
    expect(own.map((row) => row.tool)).toContain('delete_transaction')
    expect(own.some((row) => row.outcome === 'refused')).toBe(true)
    expect(own.some((row) => row.outcome === 'unfinished')).toBe(false)
    expect(JSON.stringify(own)).not.toContain('Academia')
  })
})
