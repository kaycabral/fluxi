import { localSql } from '@/db/local-sql'
import { adminClient } from './seed'

/**
 * Fixtures the session client cannot express, against the LOCAL stack only:
 * running the bank feed materialization as the daily sync does (the
 * `bank_sync_*` functions, `service_role` only) and counting a user's rows
 * across every table (the stack's own SQL endpoint, see `@/db/local-sql`).
 */

/** Materialize `spaceId` of `userId` as the daily sync does. */
export async function materializeBankFeed(
  userId: string,
  spaceId: string,
  today: string,
): Promise<void> {
  const { error } = await adminClient().rpc('bank_sync_materialize', {
    p_user: userId,
    p_space: spaceId,
    p_today: today,
  })
  if (error) throw error
}

/** Rows of `userId` across every `public` table with a `user_id` column. */
export async function rowsOfUser(userId: string): Promise<number> {
  const [row] = await localSql<{ n: number }>(
    `select coalesce(sum((xpath('/row/n/text()',
      query_to_xml(format('select count(*) as n from public.%I where user_id = %L', c.table_name, $1::text),
      false, true, '')))[1]::text::int), 0)::int as n
    from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'user_id'`,
    [userId],
  )
  return row?.n ?? 0
}

/** Whether the auth user `userId` exists. */
export async function authUserCount(userId: string): Promise<number> {
  const [row] = await localSql<{ n: number }>(
    'select count(*)::int as n from auth.users where id = $1::uuid',
    [userId],
  )
  return row?.n ?? 0
}
