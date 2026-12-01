import { fluxiDb } from '@/lib/db'
import { sql } from 'drizzle-orm'

/**
 * Permanently deletes the auth user `userId` and, by cascade, every row of it
 * (`private.delete_account`, migration 0035). `userId` must come from the
 * verified session, never from input. True when the user existed.
 */
export async function deleteAccount(userId: string): Promise<boolean> {
  const { rows } = await fluxiDb
    .db()
    .execute<{ deleted: boolean }>(sql`select private.delete_account(${userId}::uuid) as deleted`)
  return rows[0]?.deleted === true
}
