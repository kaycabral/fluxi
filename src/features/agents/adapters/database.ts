import type { FluxiClient } from '@/db'
import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * `@/lib/db` inside the `mcp` function (`scripts/build-mcp.ts` puts this one
 * in its place): the adapters ask for the same `viewerDb`, and get the client
 * of the call being answered instead of the one of the session cookie.
 */

type CallDb = { userId: string; db: FluxiClient }

const current = new AsyncLocalStorage<CallDb>()

/** Runs `work` with `call.db` as the database of `call.userId`. */
export function withDatabase<T>(call: CallDb, work: () => Promise<T>): Promise<T> {
  return current.run(call, work)
}

export function viewerDb(viewerId: string): Promise<FluxiClient> {
  const call = current.getStore()
  if (call?.userId !== viewerId) {
    return Promise.reject(new Error('viewerDb: viewer is not who the call is from'))
  }
  return Promise.resolve(call.db)
}
