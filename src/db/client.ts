import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

/**
 * Data API client typed with the generated schema (`database.types.ts`, from
 * `pnpm db:types`). The app only ever queries as the session user
 * (`authenticated`): RLS keeps every statement to that user's rows (migration
 * `*_data_api.sql`), and the adapters still filter by the active space.
 */
export type FluxiClient = SupabaseClient<Database>

export type Tables<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row']

export type Views<T extends keyof Database['public']['Views']> =
  Database['public']['Views'][T]['Row']

type Page<T> = { data: T[]; error: null } | { data: null; error: PostgrestError }

/** The data of a Data API call, throwing its error. */
export function rows<T>(
  result: { data: T; error: null } | { data: null; error: PostgrestError },
): T {
  if (result.error) throw result.error
  return result.data
}

/** The Data API returns at most `max_rows` (1000) rows per request. */
export const PAGE_SIZE = 1000

/**
 * Every row of a query, page by page (`range`), so a large ledger is never
 * cut at `max_rows`. `page` must order by a unique key, or rows could repeat
 * or go missing between pages.
 */
export async function selectAll<T>(
  page: (from: number, to: number) => PromiseLike<Page<T>>,
): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const result = await page(from, from + PAGE_SIZE - 1)
    if (result.error) throw result.error
    all.push(...result.data)
    if (result.data.length < PAGE_SIZE) return all
  }
}

/** Splits `values` in chunks: long `in.(…)` filters must fit in a request URL. */
export function chunks<T>(values: readonly T[], size = 150): T[][] {
  const out: T[][] = []
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
  return out
}

/** SQLSTATE of the refusals the RPCs raise with a reason as message (`not_found`, `stale`…). */
export const RPC_REFUSAL = 'P0001'

/** The reason an RPC refused with (SQLSTATE P0001), when it is one of `reasons`. */
export function refusalOf<R extends string>(error: unknown, reasons: readonly R[]): R | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('code' in error) || error.code !== RPC_REFUSAL) return null
  if (!('message' in error) || typeof error.message !== 'string') return null
  const { message } = error
  return reasons.find((r) => r === message) ?? null
}
