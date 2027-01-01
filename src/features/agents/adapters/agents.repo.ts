import 'server-only'

import { isAgentAccess, isSafeReturn, type AgentAccess } from '@/features/agents/core/access'
import type { OwnerAsk } from '@/features/agents/core/schemas'
import { viewerDb } from '@/lib/db'
import { FunctionsHttpError } from '@supabase/supabase-js'

/** The agents of a person: the OAuth requests to answer, and those already in. */

/** 404 = not theirs to answer; 403 = not without the second factor. */
async function askServer(userId: string, body: OwnerAsk): Promise<200 | 403 | 404> {
  const db = await viewerDb(userId)
  const answer: { error: unknown } = await db.functions.invoke('mcp/consent', { body })
  const { error } = answer
  if (error === null) return 200
  if (error instanceof FunctionsHttpError) {
    const refusal: unknown = error.context
    if (refusal instanceof Response && (refusal.status === 404 || refusal.status === 403)) {
      return refusal.status
    }
  }
  throw error instanceof Error ? error : new Error('mcp consent failed')
}

/** Whether `userId` runs Fluxi: the function knows, the app does not. */
export const isOwner = async (userId: string) => (await askServer(userId, { ask: 'owner' })) === 200

export const allowAgent = (
  userId: string,
  { clientId, name, access }: { clientId: string; name: string; access: AgentAccess },
) => askServer(userId, { ask: 'allow', clientId, name, access })

export type ConnectedAgent = {
  clientId: string
  name: string
  access: AgentAccess
  expiresAt: string
  lastUsedAt: string | null
}

/** The agents `userId` let in, while they still are. */
export async function listAgents(userId: string): Promise<ConnectedAgent[]> {
  const { data } = await (await viewerDb(userId)).rpc('own_agents').throwOnError()
  return data.flatMap(({ client_id, name, access, expires_at, last_used_at }) =>
    isAgentAccess(access)
      ? [{ clientId: client_id, name, access, expiresAt: expires_at, lastUsedAt: last_used_at }]
      : [],
  )
}

/** Stops at once, token included; coming back asks the person again. */
export async function disconnectAgent(userId: string, clientId: string): Promise<void> {
  const db = await viewerDb(userId)
  await db.rpc('disconnect_agent', { p_client: clientId }).throwOnError()
}

/** Someone asking to be let in; `redirectUrl` = they already were. */
export type AuthorizationRequest =
  { redirectUrl: string } | { clientId: string; name: string; returnsTo: string; email: string }

/** Null = no such request: expired, answered or of someone else. */
export async function readAuthorization(
  userId: string,
  authorizationId: string,
): Promise<AuthorizationRequest | null> {
  const db = await viewerDb(userId)
  const { data } = await db.auth.oauth.getAuthorizationDetails(authorizationId)
  if (data === null) return null
  if (!('authorization_id' in data)) {
    return isSafeReturn(data.redirect_url) ? { redirectUrl: data.redirect_url } : null
  }
  if (!isSafeReturn(data.redirect_uri)) return null
  return {
    clientId: data.client.id,
    name: (data.client.name || 'Agente sem nome').slice(0, 120),
    returnsTo: data.redirect_uri,
    email: data.user.email,
  }
}

/** Answers the request; where to send the browser next. */
export async function answerAuthorization(
  userId: string,
  authorizationId: string,
  approved: boolean,
): Promise<string> {
  const { oauth } = (await viewerDb(userId)).auth
  const options = { skipBrowserRedirect: true }
  const { data, error } = approved
    ? await oauth.approveAuthorization(authorizationId, options)
    : await oauth.denyAuthorization(authorizationId, options)
  if (error) throw error
  return data.redirect_url
}
