import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import postgres, { type Sql } from 'postgres'

/**
 * Dedicated database for the Postgres suite of the bank sync
 * (`vitest.pg.config.ts`), in the SAME local Postgres as the dev stack
 * (`postgres` database). The suite truncates every table and deletes every
 * auth user between tests, so it must never run against the dev database,
 * which holds real data.
 *
 * Supabase's `auth` schema lives only in the `postgres` database (GoTrue
 * migrates it there), so the test database gets a minimal stub: the columns of
 * `auth.users` the migrations (FK + trigger) and `seedUser` touch, and
 * `auth.uid()` / `auth.jwt()` reading `request.jwt.claims` like the real ones.
 * Roles (`anon`, `authenticated`, `service_role`, `fluxi_sync`) are
 * cluster-wide and already exist; the API-role grants Supabase sets up on
 * `public` are mirrored before the migrations (which revoke them), so the
 * access tests prove the same thing they would on the real database.
 */
export const TEST_DATABASE = 'fluxi_test'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', 'postgres'])

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../supabase/migrations',
)

/** `baseUrl` (any database of the local stack) pointed at {@link TEST_DATABASE}. */
export function testDatabaseUrl(baseUrl: string): string {
  const url = new URL(baseUrl)
  if (!LOCAL_HOSTS.has(url.hostname)) {
    throw new Error(`refusing to use a non-local Postgres for tests (host: ${url.hostname})`)
  }
  url.pathname = `/${TEST_DATABASE}`
  return url.toString()
}

/** Throws unless `url` is the local test database. */
export function assertTestDatabaseUrl(raw: string | undefined): void {
  const url = raw === undefined || raw === '' ? null : new URL(raw)
  if (url === null || !LOCAL_HOSTS.has(url.hostname) || url.pathname !== `/${TEST_DATABASE}`) {
    const target = url === null ? '(unset)' : `${url.hostname}${url.pathname}`
    throw new Error(
      `refusing to run a destructive test helper outside ${TEST_DATABASE} (${target})`,
    )
  }
}

/**
 * Throws unless `sql` is connected to the local test database. Checks both the
 * configured URL and what the server reports, so a misconfigured env cannot
 * redirect a wipe to the dev database.
 */
export async function assertTestDatabase(sql: Sql): Promise<void> {
  assertTestDatabaseUrl(process.env.POSTGRES_URL)
  const [row] = await sql<{ name: string }[]>`select current_database() as name`
  if (row?.name !== TEST_DATABASE) {
    throw new Error(`refusing to run a destructive test helper on database ${row?.name ?? '?'}`)
  }
}

const BIGINT = 20
const DATE = 1082

/**
 * Owner connection (`POSTGRES_URL`, the `postgres` user, which bypasses RLS)
 * to the test database: fixtures and assertions. Rows come back camelCased,
 * `bigint` (cents) as numbers and `date` as `YYYY-MM-DD`, like the app reads them.
 */
export function ownerSql(): Sql {
  const url = process.env.POSTGRES_URL
  assertTestDatabaseUrl(url)
  return postgres(url ?? '', {
    prepare: false,
    max: 1,
    onnotice: () => {},
    transform: postgres.camel,
    types: {
      bigint: {
        to: BIGINT,
        from: [BIGINT],
        serialize: (value: number) => String(value),
        parse: (value: string) => Number(value),
      },
      date: {
        to: DATE,
        from: [DATE],
        serialize: (value: string) => value,
        parse: (value: string) => value,
      },
    },
  })
}

let shared: Sql | undefined

/** The suite's shared owner connection ({@link ownerSql}), opened on first use. */
export function owner(): Sql {
  shared ??= ownerSql()
  return shared
}

/** Closes {@link owner} (after each file). */
export async function closeOwner(): Promise<void> {
  await shared?.end()
  shared = undefined
}

const AUTH_STUB = `
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key,
  instance_id uuid,
  aud varchar(255),
  role varchar(255),
  email varchar(255),
  raw_user_meta_data jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  confirmation_token varchar(255),
  recovery_token varchar(255),
  email_change_token_new varchar(255),
  email_change varchar(255),
  email_change_token_current varchar(255) default '',
  phone_change text default '',
  phone_change_token varchar(255) default '',
  reauthentication_token varchar(255) default ''
);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on functions to anon, authenticated, service_role;
create table if not exists public.test_migrations (version text primary key);
`

// The suite impersonates `fluxi_sync` (migration 0014) and `authenticated`
// with `set role`, which needs the SET option on the membership (PG16+ only
// grants ADMIN to the creator).
const ROLE_MEMBERSHIPS = `
grant fluxi_sync to current_user with inherit false, set true;
grant authenticated to current_user with inherit false, set true;
`

const DUPLICATE_DATABASE = '42P04'

async function withSql<T>(url: string, run: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} })
  try {
    return await run(sql)
  } finally {
    await sql.end()
  }
}

/** Creates {@link TEST_DATABASE}; one left by the Drizzle era (`drizzle` schema) is recreated. */
async function createDatabase(adminUrl: string, testUrl: string): Promise<void> {
  const exists = await withSql(adminUrl, async (sql) => {
    const found = await sql`select 1 from pg_database where datname = ${TEST_DATABASE}`
    return found.length > 0
  })
  if (exists) {
    const legacy = await withSql(testUrl, async (sql) => {
      const found = await sql`select 1 from pg_namespace where nspname = 'drizzle'`
      return found.length > 0
    })
    if (!legacy) return
    await withSql(adminUrl, (sql) => sql.unsafe(`drop database ${TEST_DATABASE} with (force)`))
  }
  try {
    await withSql(adminUrl, (sql) => sql.unsafe(`create database ${TEST_DATABASE}`))
  } catch (error) {
    // A concurrent run created it first: fine.
    if (!(error instanceof Error && 'code' in error && error.code === DUPLICATE_DATABASE)) {
      throw error
    }
  }
}

/** Applies the `supabase/migrations` not applied yet, in order, each in its transaction. */
async function migrate(sql: Sql): Promise<void> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort()
  const applied = new Set(
    (await sql<{ version: string }[]>`select version from public.test_migrations`).map(
      (r) => r.version,
    ),
  )
  for (const file of files) {
    const version = file.split('_')[0] ?? file
    if (applied.has(version)) continue
    const body = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8')
    await sql.begin(async (tx) => {
      await tx.unsafe(body)
      await tx`insert into public.test_migrations (version) values (${version})`
    })
  }
}

/**
 * Create (if missing) and migrate {@link TEST_DATABASE} next to `baseUrl`'s
 * database, as the owner. Idempotent; returns the test database URL.
 */
export async function prepareTestDatabase(baseUrl: string): Promise<string> {
  const testUrl = testDatabaseUrl(baseUrl)
  const adminUrl = new URL(testUrl)
  adminUrl.pathname = '/postgres'
  await createDatabase(adminUrl.toString(), testUrl)
  await withSql(testUrl, async (sql) => {
    await sql.unsafe(AUTH_STUB)
    await migrate(sql)
    await sql.unsafe(ROLE_MEMBERSHIPS)
  })
  return testUrl
}
