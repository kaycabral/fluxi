import 'server-only'

import { refusalOf } from '@/db'
import { viewerDb } from '@/lib/db'

/**
 * "Buscar novidades dos bancos": the runs live in the database
 * (`start_bank_refresh`, `bank_refresh_result`); the app only asks, as the
 * session user.
 */

const REFUSALS = ['no bank connection', 'bank sync not configured', 'not signed in'] as const

export type RefreshRefusal = (typeof REFUSALS)[number]

/** Starts a sync (or joins the one still going); the refusal when the database says no. */
export async function startBankRefresh(
  userId: string,
): Promise<{ ok: true; runId: string } | { ok: false; refusal: RefreshRefusal }> {
  const client = await viewerDb(userId)
  const { data, error } = await client.rpc('start_bank_refresh')
  if (error) {
    const refusal = refusalOf(error, REFUSALS)
    if (refusal === null) throw new Error(`start_bank_refresh: ${error.message}`)
    return { ok: false, refusal }
  }
  return { ok: true, runId: data }
}

export type RefreshRun = { done: boolean; ok: boolean; created: number }

/** How the user's run stands; null when there is no such run. */
export async function bankRefreshResult(userId: string, runId: string): Promise<RefreshRun | null> {
  const client = await viewerDb(userId)
  const { data, error } = await client.rpc('bank_refresh_result', { p_run: runId })
  if (error) throw new Error(`bank_refresh_result: ${error.message}`)
  return data[0] ?? null
}
