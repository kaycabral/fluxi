import { createHash, createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'

/**
 * Tests only: an agent connecting itself as a real one does (registration,
 * authorization with PKCE, token), against the LOCAL Supabase Auth at `base`.
 */

export const AGENT_CALLBACK = 'http://127.0.0.1:9/callback'

const post = (url: string, body: BodyInit, type: string) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': type }, body })

export type AskingAgent = {
  clientId: string
  authorizationId: string
  /** The consent page, as the browser of the person is sent to it. */
  consentUrl: string
  /** The token, out of the address the person's answer went to. */
  token: (answeredTo: string) => Promise<string>
}

async function registerAgent(base: string, name: string): Promise<string> {
  const registered = await post(
    `${base}/auth/v1/oauth/clients/register`,
    JSON.stringify({
      client_name: name,
      redirect_uris: [AGENT_CALLBACK],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
    }),
    'application/json',
  )
  return z.object({ client_id: z.string() }).parse(await registered.json()).client_id
}

/** `madeClient` = one already made by hand, as in the panel. */
export async function askForAccess(
  base: string,
  name: string,
  madeClient?: string,
): Promise<AskingAgent> {
  const clientId = madeClient ?? (await registerAgent(base, name))
  const verifier = randomBytes(32).toString('base64url')
  const asked = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: AGENT_CALLBACK,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state: 'state',
    scope: 'email',
  })
  const page = await fetch(`${base}/auth/v1/oauth/authorize?${asked}`, { redirect: 'manual' })
  const consentUrl = page.headers.get('location') ?? ''
  return {
    clientId,
    consentUrl,
    authorizationId: new URL(consentUrl).searchParams.get('authorization_id') ?? '',
    token: async (answeredTo) => {
      const given = await post(
        `${base}/auth/v1/oauth/token`,
        new URLSearchParams({
          grant_type: 'authorization_code',
          code: new URL(answeredTo).searchParams.get('code') ?? '',
          redirect_uri: AGENT_CALLBACK,
          client_id: clientId,
          code_verifier: verifier,
        }),
        'application/x-www-form-urlencoded',
      )
      return z.object({ access_token: z.string() }).parse(await given.json()).access_token
    },
  }
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** What an authenticator app shows for `secret` (RFC 6238), `step` codes from now. */
export function authenticatorCode(secret: string, step = 0): string {
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + step))
  const hash = createHmac('sha1', key).update(counter).digest()
  const code = hash.readUInt32BE(hash.readUInt8(19) & 15) & 0x7f_ff_ff_ff
  return String(code % 1_000_000).padStart(6, '0')
}
