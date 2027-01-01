import type { FluxiClient } from '@/db'
import { z } from 'zod'

/**
 * How an app finds the client it signs in with, so that no one pastes an id.
 * Supabase Auth's own registration stays closed: this one creates nothing, it
 * only tells an app whose return address is already in the door's client
 * (made by hand in the panel) which client that is. The rest of the sign-in is
 * Supabase Auth's, so the metadata is its own with two lines changed.
 */

export const ISSUER_PATH = '/.well-known/openid-configuration'
export const REGISTER_PATH = '/register'

type Answer = { status: number; body: object }

export async function describeIssuer(authUrl: string, resource: string): Promise<Answer> {
  const response = await fetch(`${authUrl}/.well-known/oauth-authorization-server`)
  if (!response.ok) return { status: 503, body: { error: 'temporarily_unavailable' } }
  const own = z.record(z.string(), z.unknown()).parse(await response.json())
  return {
    status: 200,
    body: { ...own, issuer: resource, registration_endpoint: `${resource}${REGISTER_PATH}` },
  }
}

const askedSchema = z.object({ redirect_uris: z.array(z.string()).min(1).max(10) })

export async function register(
  request: Request,
  admin: FluxiClient,
  clientName: string,
): Promise<Answer> {
  const asked = askedSchema.safeParse(await request.json().catch(() => null))
  if (!asked.success) return { status: 400, body: { error: 'invalid_client_metadata' } }
  const { data, error } = await admin.auth.admin.oauth.listClients({ page: 1, perPage: 100 })
  if (error) throw error
  const client = data.clients.find((c) => c.client_name === clientName)
  const returns = asked.data.redirect_uris.filter((uri) => client?.redirect_uris.includes(uri))
  if (client === undefined || returns.length === 0) {
    return { status: 400, body: { error: 'invalid_redirect_uri' } }
  }
  return {
    status: 201,
    body: {
      client_id: client.client_id,
      client_name: client.client_name,
      redirect_uris: returns,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
  }
}
