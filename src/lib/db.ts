// Server-side data access for the app, through the Supabase Data API.
//
// `server-only` fails the build if this module ever lands in a client bundle.
// The app holds no database credential and no secret key: every query runs as
// the session user (`authenticated`), and RLS decides the rows
// (docs/adr/0001-native-data-api.md).

import 'server-only'

import type { Database, FluxiClient } from '@/db'
import * as queries from '@/db'
import { getServerUser } from '@/lib/auth/server'
import { supabasePublicConfig } from '@cbrl/supabase'
import { createSupabaseServerClient } from '@cbrl/supabase/server'
import { createClient } from '@supabase/supabase-js'
import { connection } from 'next/server'

export type { FluxiClient, Profile } from '@/db'

let anonymous: FluxiClient | undefined

/**
 * Anonymous client for the health probe: no cookies and no auth module, so
 * concurrent requests never wait on a session lock. Per request (after
 * `connection()`), never part of a prerender, where an uncached `fetch`
 * would never resolve.
 */
async function anonDb(): Promise<FluxiClient> {
  await connection()
  if (anonymous) return anonymous
  const config = supabasePublicConfig()
  if (!config) throw new Error('Supabase is not configured')
  anonymous = createClient<Database>(config.url, config.key, {
    accessToken: () => Promise.resolve(null),
  })
  return anonymous
}

/**
 * The session client of this request, reading and writing as `viewerId`. The
 * identity RLS sees always comes from the verified JWT in the cookies;
 * `viewerId` (the scope's user) only states the caller's intent and must
 * match it, so a mix-up fails instead of acting as someone else.
 */
export async function viewerDb(viewerId: string): Promise<FluxiClient> {
  const user = await getServerUser()
  if (user?.id !== viewerId) throw new Error('viewerDb: viewer is not the session user')
  const db = await createSupabaseServerClient<Database>()
  if (!db) throw new Error('Supabase is not configured')
  return db
}

/** Health probe: one anonymous RPC through the Data API down to Postgres. */
export async function pingDatabase(): Promise<void> {
  const db = await anonDb()
  const { error } = await db.rpc('health_check')
  if (error) throw error
}

export async function getProfile(id: string) {
  return queries.getProfile(await viewerDb(id), id)
}
