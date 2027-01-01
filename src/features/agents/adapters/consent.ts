import { refusalOf, type FluxiClient } from '@/db'
import { confirmedJustNow, ownerAskSchema } from '@/features/agents/core/schemas'
import { bearerOf, claimsOf, oauthClientOf } from '@/features/bank-feed/adapters/bearer'

/**
 * What the consent page asks the `mcp` function, with the session of whoever
 * opened it: whether they run Fluxi, and to let an agent in. Everyone lets one
 * into their own money. Into the system, only who runs Fluxi, which only the
 * function knows, and with the second factor typed just now: a stolen session
 * is not enough.
 */

export const CONSENT_PATH = '/consent'

export async function answerConsent(
  request: Request,
  { admin, ownerId, now }: { admin: FluxiClient; ownerId: string; now: Date },
): Promise<{ status: number; body: { ok: boolean } }> {
  const token = bearerOf(request)
  const { data } = token === null ? { data: null } : await admin.auth.getUser(token)
  // An agent never lets another in, nor raises what it may do itself.
  if (token === null || !data?.user || oauthClientOf(token) !== null) {
    return { status: 404, body: { ok: false } }
  }
  const userId = data.user.id
  const asked = ownerAskSchema.safeParse(await request.json().catch(() => null))
  if (!asked.success) return { status: 400, body: { ok: false } }
  const ofTheSystem = asked.data.ask === 'owner' || asked.data.access === 'operate'
  if (ofTheSystem && userId !== ownerId) return { status: 404, body: { ok: false } }
  if (asked.data.ask === 'allow') {
    const { clientId, name, access } = asked.data
    if (access === 'operate' && !confirmedJustNow(claimsOf(token), now)) {
      return { status: 403, body: { ok: false } }
    }
    const { error } = await admin.rpc('agent_allow', {
      p_user: userId,
      p_client: clientId,
      p_name: name,
      p_access: access,
    })
    // The client is of the other server: the page never offers it.
    if (refusalOf(error, ['agent_other_server'])) return { status: 404, body: { ok: false } }
    if (error) throw error
  }
  return { status: 200, body: { ok: true } }
}
