import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import type { FluxiClient } from './client'
import type { Database } from './database.types'

/**
 * Clients of the Data API integration suite (`vitest.db.config.ts`), against
 * the LOCAL stack only. Each test signs up its own users (unique e-mails per
 * run) and never deletes anything it did not create, so the suite can share
 * the dev database: it never truncates.
 *
 * The adapters reach the database through `viewerDb` (`@/lib/db`), which the
 * suite replaces with {@link viewerDb} below (`vitest.db.files.ts`): the
 * client signed in as that user, as the session client is in the app.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required (see vitest.db.config.ts)`)
  return value
}

function localUrl(): string {
  const url = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
  const host = new URL(url).hostname
  if (!LOCAL_HOSTS.has(host)) throw new Error(`refusing a non-local Supabase (host: ${host})`)
  return url
}

function client(key: string): FluxiClient {
  return createClient<Database>(localUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

let admin: FluxiClient | undefined

/** Secret-key client of the LOCAL stack (bypasses RLS): fixtures and assertions only. */
export function adminDb(): FluxiClient {
  admin ??= client(requireEnv('SUPABASE_SECRET_KEY'))
  return admin
}

/** A client with no session (`anon`). */
export function anonDb(): FluxiClient {
  return client(requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'))
}

const run = Math.random().toString(36).slice(2, 8)
const signedIn = new Map<string, FluxiClient>()

export type TestUser = {
  id: string
  /** Signed in as this user (`authenticated`). */
  db: FluxiClient
  /** The user's personal space (created by the auth trigger). */
  scope: { userId: string; spaceId: string }
}

/** A new password user of the LOCAL stack, signed in, with their personal space. */
export async function signUp(name: string): Promise<TestUser> {
  const email = `${name}-${run}-${randomUUID().slice(0, 4)}@test.local`
  const password = `pw-${run}-${name}`
  const { data, error } = await adminDb().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name },
  })
  if (error) throw error
  const db = client(requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'))
  const signIn = await db.auth.signInWithPassword({ email, password })
  if (signIn.error) throw signIn.error
  const id = data.user.id
  signedIn.set(id, db)
  const space = await db
    .from('spaces')
    .select('id')
    .eq('user_id', id)
    .eq('kind', 'personal')
    .single()
  if (space.error) throw space.error
  return { id, db, scope: { userId: id, spaceId: space.data.id } }
}

/** Stand-in for `viewerDb` (`@/lib/db`): the client signed in as `viewerId`. */
export function viewerDb(viewerId: string): Promise<FluxiClient> {
  const db = signedIn.get(viewerId)
  if (db === undefined) throw new Error(`viewerDb: ${viewerId} is not signed in`)
  return Promise.resolve(db)
}

/** Deletes the users this run created (their rows cascade). */
export async function deleteTestUsers(): Promise<void> {
  for (const id of signedIn.keys()) {
    const { error } = await adminDb().auth.admin.deleteUser(id)
    // A test may have deleted its user already (account erasure).
    if (error && error.status !== 404) throw error
  }
  signedIn.clear()
}
