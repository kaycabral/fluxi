import { z } from 'zod'
import {
  pluggyAccountSchema,
  pluggyIdentitySchema,
  pluggyItemSchema,
  pluggyTransactionSchema,
  transactionsPageSchema,
  type PluggyAccount,
  type PluggyConfig,
  type PluggyIdentity,
  type PluggyItem,
  type PluggyTransaction,
} from '../core/pluggy.ts'

/**
 * Minimal Pluggy API client for the personal (Meu Pluggy) feed. The client
 * secret only lives in this process: it is exchanged for a short-lived API key
 * (POST /auth) and never logged. Retries 429/5xx with backoff. Web-standard
 * `fetch` only, so the `pluggy-sync` Edge Function (Deno) imports it as is.
 */

const API = 'https://api.pluggy.ai'
const MAX_ATTEMPTS = 5

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const errorSchema = z.object({ message: z.string().optional(), code: z.number().optional() })

async function request(url: string, init: RequestInit): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, init)
    if (response.ok) return response.json()
    const retryable = response.status === 429 || response.status >= 500
    if (retryable && attempt < MAX_ATTEMPTS) {
      await sleep(500 * 2 ** attempt)
      continue
    }
    const body = errorSchema.safeParse(await response.json().catch(() => ({})))
    const message = body.success && body.data.message ? `: ${body.data.message}` : ''
    throw new Error(
      `pluggy ${init.method ?? 'GET'} ${new URL(url).pathname} → ${response.status}${message}`,
    )
  }
}

export type PluggyClient = {
  getItem(itemId: string): Promise<PluggyItem>
  listAccounts(itemId: string): Promise<PluggyAccount[]>
  /** Every transaction of the account; only those dated `dateFrom` (YYYY-MM-DD) on, when given. */
  listTransactions(accountId: string, dateFrom?: string): Promise<PluggyTransaction[]>
  /** `companyName`/`documentType` of the item's identity only; null when Pluggy has none. */
  getIdentity(itemId: string): Promise<PluggyIdentity | null>
  /**
   * Asks Pluggy to fetch the item from the institution now (`PATCH
   * /items/{id}`); false when Pluggy refuses (too soon, a Meu Pluggy proxy
   * item, user action needed). Never throws on a refusal.
   */
  updateItem(itemId: string): Promise<boolean>
}

export async function createPluggyClient(
  config: Pick<PluggyConfig, 'clientId' | 'clientSecret'>,
): Promise<PluggyClient> {
  const auth = z.object({ apiKey: z.string() }).parse(
    await request(`${API}/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: config.clientId, clientSecret: config.clientSecret }),
    }),
  )
  const get = (pathAndQuery: string) =>
    request(`${API}${pathAndQuery}`, { headers: { 'X-API-KEY': auth.apiKey } })

  return {
    async updateItem(itemId) {
      try {
        await request(`${API}/items/${encodeURIComponent(itemId)}`, {
          method: 'PATCH',
          headers: { 'X-API-KEY': auth.apiKey, 'Content-Type': 'application/json' },
          body: '{}',
        })
        return true
      } catch {
        return false
      }
    },
    async getItem(itemId) {
      return pluggyItemSchema.parse(await get(`/items/${encodeURIComponent(itemId)}`))
    },
    async listAccounts(itemId) {
      const out: PluggyAccount[] = []
      for (let page = 1; ; page++) {
        const json = z
          .object({ results: z.array(pluggyAccountSchema), totalPages: z.number() })
          .parse(
            await get(`/accounts?itemId=${encodeURIComponent(itemId)}&pageSize=500&page=${page}`),
          )
        out.push(...json.results)
        if (page >= json.totalPages) return out
      }
    },
    async getIdentity(itemId) {
      try {
        // The schema keeps two fields; the rest of the payload is dropped unread.
        return pluggyIdentitySchema.parse(
          await get(`/identity?itemId=${encodeURIComponent(itemId)}`),
        )
      } catch {
        // No identity for this connector (404) or a transient failure: the
        // suggestion falls back to the account owner / institution.
        return null
      }
    },
    async listTransactions(accountId, dateFrom) {
      const out: PluggyTransaction[] = []
      // Cursor pagination: `next` is a ready-made query string for /v2/transactions.
      const since = dateFrom === undefined ? '' : `&dateFrom=${encodeURIComponent(dateFrom)}`
      let next: string | null = `?accountId=${encodeURIComponent(accountId)}${since}`
      while (next !== null) {
        const page = transactionsPageSchema.parse(await get(`/v2/transactions${next}`))
        out.push(...page.results.map((r) => pluggyTransactionSchema.parse(r)))
        next = page.next
      }
      return out
    },
  }
}
