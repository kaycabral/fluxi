import { readLocalSupabase } from '@cbrl/supabase/local'
import postgres, { type Sql } from 'postgres'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])

let owner: Sql | undefined

/**
 * Owner connection to the LOCAL stack's database, for the few fixtures the
 * Data API cannot express: running the bank feed materialization (schema
 * `private`, not exposed) and counting a user's rows across every table.
 * Refuses any non-local host.
 */
function ownerSql(): Sql {
  if (owner) return owner
  const url = readLocalSupabase().dbUrl
  const host = new URL(url).hostname
  if (!LOCAL_HOSTS.has(host)) throw new Error(`refusing a non-local Postgres (host: ${host})`)
  owner = postgres(url, { prepare: false, max: 1 })
  return owner
}

/** Materialize `spaceId` of `userId` as the daily sync does. */
export async function materializeBankFeed(
  userId: string,
  spaceId: string,
  today: string,
): Promise<void> {
  await ownerSql()`select private.materialize_bank_feed(${userId}::uuid, ${spaceId}::uuid, ${today}::date)`
}

/** Rows of `userId` across every `public` table with a `user_id` column. */
export async function rowsOfUser(userId: string): Promise<number> {
  const [row] = await ownerSql()<{ n: number }[]>`
    select coalesce(sum((xpath('/row/n/text()',
      query_to_xml(format('select count(*) as n from public.%I where user_id = %L', c.table_name, ${userId}::text),
      false, true, '')))[1]::text::int), 0)::int as n
    from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'user_id'`
  return row?.n ?? 0
}

/** Whether the auth user `userId` exists. */
export async function authUserCount(userId: string): Promise<number> {
  const [row] = await ownerSql()<
    { n: number }[]
  >`select count(*)::int as n from auth.users where id = ${userId}::uuid`
  return row?.n ?? 0
}
