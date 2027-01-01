import { loadSearch } from '@/features/ledger/adapters/views'
import { parseSearchParams } from '@/features/ledger/core/search'
import { getServerScope } from '@/features/spaces/adapters/scope'
import { viewerToday } from '@/lib/viewer-day'

/** One user's ledger: never stored by a shared cache nor by the browser. */
const HEADERS = { 'cache-control': 'private, no-store' }

/**
 * What the session's whole ledger has for a query of "Transações"
 * (`SEARCH_PARAMS`, as the body). A read, but POST: what someone searches for
 * in their finances stays out of the request logs, which keep URLs.
 */
export async function POST(request: Request): Promise<Response> {
  const scope = await getServerScope()
  if (!scope) return Response.json({ error: 'unauthenticated' }, { status: 401, headers: HEADERS })
  const query = parseSearchParams(new URLSearchParams(await request.text()))
  const found = await loadSearch(scope, query, await viewerToday())
  // `parts`: still read by the screens left open since before splits were removed.
  return found.ok
    ? Response.json({ ...found.data, parts: [] }, { headers: HEADERS })
    : Response.json({ error: 'unavailable' }, { status: 503, headers: HEADERS })
}
