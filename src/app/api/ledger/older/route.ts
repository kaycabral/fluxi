import { loadOlderBlock } from '@/features/ledger/adapters/views'
import { BLOCK_MONTHS } from '@/features/ledger/core/history'
import { diffMonths } from '@/features/ledger/core/month'
import { monthSchema } from '@/features/ledger/core/schemas'
import { getServerScope } from '@/features/spaces/adapters/scope'
import { viewerToday } from '@/lib/viewer-day'

/** One user's ledger: never stored by a shared cache nor by the browser. */
const HEADERS = { 'cache-control': 'private, no-store' }

/**
 * An older block of the session's ledger, `?from=YYYY-MM&before=YYYY-MM`
 * (`useLedgerHistory`). A route and not a server action: actions queue one at
 * a time and hold the router back, and this runs behind the user's clicks.
 */
export async function GET(request: Request): Promise<Response> {
  const scope = await getServerScope()
  if (!scope) return Response.json({ error: 'unauthenticated' }, { status: 401, headers: HEADERS })
  const params = new URL(request.url).searchParams
  const from = monthSchema.safeParse(params.get('from'))
  const before = monthSchema.safeParse(params.get('before'))
  const month = (await viewerToday()).slice(0, 7)
  const valid =
    from.success &&
    before.success &&
    from.data < before.data &&
    before.data <= month &&
    diffMonths(from.data, before.data) <= BLOCK_MONTHS.max
  if (!valid) return Response.json({ error: 'invalid window' }, { status: 400, headers: HEADERS })
  const block = await loadOlderBlock(scope, from.data, before.data)
  return block.ok
    ? Response.json(block.data, { headers: HEADERS })
    : Response.json({ error: 'unavailable' }, { status: 503, headers: HEADERS })
}
