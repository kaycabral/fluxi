import type { Sql } from 'postgres'
import { assertTestDatabase } from './test-database'

export type SeedUserInput = {
  id: string
  email: string
  displayName?: string
  avatarUrl?: string | null
}

/**
 * Insert an auth user in the TEST database (the `on_auth_user_created`
 * trigger creates its profile and personal space). Fixture builder for the
 * Postgres suite only; real users come from Google sign-in.
 */
export async function seedUser(sql: Sql, input: SeedUserInput): Promise<void> {
  const metadata = { full_name: input.displayName ?? null, avatar_url: input.avatarUrl ?? null }
  await sql`
    insert into auth.users (
      id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    )
    values (
      ${input.id}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      ${input.email}, ${sql.json(metadata)}, now(), now(), '', '', '', '', '', '', '', ''
    )`
}

/** The scope of `userId`'s personal space (`ensure_personal_space` heals a missing one). */
export async function personalScope(
  sql: Sql,
  userId: string,
): Promise<{ userId: string; spaceId: string }> {
  const [row] = await sql<{ id: string }[]>`select public.ensure_personal_space(${userId}) as id`
  if (row === undefined) throw new Error('personal space missing')
  return { userId, spaceId: row.id }
}

/**
 * Empty app tables and auth users of the TEST database (Postgres suite only).
 * Refuses any other database — see `assertTestDatabase`.
 */
export async function truncateFluxiTables(sql: Sql): Promise<void> {
  await assertTestDatabase(sql)
  await sql`truncate table profiles restart identity cascade`
  await sql`delete from auth.users`
}
