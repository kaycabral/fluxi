import 'server-only'

import { refusalOf } from '@/db'
import { viewerDb } from '@/lib/db'

/**
 * "Atualizar saldo de hoje": the throttle and the trigger live in the
 * database (`request_bank_refresh`, `bank_refresh_available_at`); the app only
 * asks, as the session user.
 */

const REFUSALS = ['refresh not available yet', 'no bank connection', 'not signed in'] as const

export type RefreshRefusal = (typeof REFUSALS)[number]

/** When the user may ask again (ISO), or null when they may ask now. */
export async function bankRefreshAvailableAt(userId: string): Promise<string | null> {
  const client = await viewerDb(userId)
  const { data, error } = await client.rpc('bank_refresh_available_at')
  if (error) throw new Error(`bank_refresh_available_at: ${error.message}`)
  return data ?? null
}

/** Starts the sync now; the refusal when the database says no. */
export async function requestBankRefresh(
  userId: string,
): Promise<{ ok: true; availableAt: string | null } | { ok: false; refusal: RefreshRefusal }> {
  const client = await viewerDb(userId)
  const { data, error } = await client.rpc('request_bank_refresh')
  if (error) {
    const refusal = refusalOf(error, REFUSALS)
    if (refusal === null) throw new Error(`request_bank_refresh: ${error.message}`)
    return { ok: false, refusal }
  }
  return { ok: true, availableAt: data ?? null }
}
