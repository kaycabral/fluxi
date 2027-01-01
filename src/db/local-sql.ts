import { requireEnv } from '@cbrl/env'

/**
 * Raw SQL against the LOCAL stack, for what the Data API never exposes: the
 * `private` helpers the tests compare with the TS core, a statement of an old
 * migration inside a rolled-back transaction, auth users and Vault secrets
 * of local fixtures (tests, E2E, `pnpm pluggy:env`). It goes through the
 * stack's own Postgres meta endpoint (`/pg/query`, the one Studio uses), as
 * the owner: there is no database driver in the project. Refuses any
 * non-local URL.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])

function localApiUrl(): string {
  const url = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
  const host = new URL(url).hostname
  if (!LOCAL_HOSTS.has(host)) throw new Error(`refusing a non-local Supabase (host: ${host})`)
  return url
}

/**
 * Runs `query` (`$1`… placeholders, `params` in order) and returns its rows
 * as Postgres returns them (snake_case; `bigint` as text). A multi-statement
 * `query` returns the rows of its last statement.
 */
export async function localSql<T>(query: string, params: readonly unknown[] = []): Promise<T[]> {
  const key = requireEnv('SUPABASE_SECRET_KEY')
  const response = await fetch(`${localApiUrl()}/pg/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, parameters: params }),
  })
  const body: unknown = await response.json()
  if (!response.ok) {
    const message =
      typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : 'failed'
    throw new Error(`localSql: ${message}`)
  }
  if (!isRows<T>(body)) throw new Error('localSql: unexpected response')
  return body
}

/**
 * The endpoint answers the rows of the caller's own query on the local
 * stack: their shape is the query's, which the caller names as `T`.
 */
function isRows<T>(body: unknown): body is T[] {
  return Array.isArray(body)
}

const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())

/**
 * Tagged-template form of {@link localSql}: interpolations become parameters
 * and column names come back camelCased.
 *
 *   const rows = await sql<{ id: string }>`select id from spaces where user_id = ${id}`
 */
export async function sql<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]> {
  const query = strings.reduce((out, part, i) => `${out}$${i}${part}`)
  const rows = await localSql<Record<string, unknown>>(query, values)
  const camelRows = rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key), value])),
  )
  if (!isRows<T>(camelRows)) throw new Error('sql: unexpected rows')
  return camelRows
}

const seeded = new Set<string>()

/** Creates a confirmed auth user of the LOCAL stack (the trigger adds profile and personal space). */
export async function seedAuthUser(label: string): Promise<{ userId: string; spaceId: string }> {
  const [user] = await sql<{ id: string }>`
    insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at,
      updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated',
      'authenticated', ${`${label}-${crypto.randomUUID()}@test.local`}, '{}', now(), now(),
      '', '', '', '')
    returning id`
  if (user === undefined) throw new Error('user not created')
  seeded.add(user.id)
  const [space] = await sql<{ id: string }>`select public.ensure_personal_space(${user.id}) as id`
  if (space === undefined) throw new Error('personal space missing')
  return { userId: user.id, spaceId: space.id }
}

/** Removes the auth users {@link seedAuthUser} created (their rows cascade). */
export async function dropSeededUsers(): Promise<void> {
  if (seeded.size === 0) return
  const ids = [...seeded]
  seeded.clear()
  await sql`delete from auth.users where id = any(${ids}::uuid[])`
}
