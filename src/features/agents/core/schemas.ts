import { z } from 'zod'
import { AGENT_ACCESS } from './access'

const clientIdSchema = z.string().min(1).max(200)
const accessSchema = z.enum(AGENT_ACCESS, 'Escolha o que o agente pode fazer.')

/** What the consent page asks the `mcp` function (`adapters/consent.ts`). */
export const ownerAskSchema = z.discriminatedUnion('ask', [
  z.object({ ask: z.literal('owner') }),
  z.object({
    ask: z.literal('allow'),
    clientId: clientIdSchema,
    name: z.string().min(1).max(120),
    access: accessSchema,
  }),
])
export type OwnerAsk = z.infer<typeof ownerAskSchema>

/** How long the code of the second factor is good for, to let one agent in. */
const FRESH_SECONDS = 10 * 60

const confirmedSchema = z.object({
  aal: z.literal('aal2'),
  amr: z.array(z.object({ method: z.string(), timestamp: z.number() })),
})

/** Whether the person behind these (verified) claims typed the code of their app just now. */
export function confirmedJustNow(claims: object, now: Date): boolean {
  const session = confirmedSchema.safeParse(claims)
  if (!session.success) return false
  const oldest = now.getTime() / 1000 - FRESH_SECONDS
  return session.data.amr.some((a) => a.method === 'totp' && a.timestamp >= oldest)
}

/** The id Supabase Auth gives an authorization being asked for. */
export const authorizationIdSchema = z.string().regex(/^[\w-]{8,200}$/, 'Pedido inválido.')

/** Which agent to disconnect. */
export const disconnectAgentSchema = z.object({ clientId: clientIdSchema })

/** The answer of the consent page; `access: null` = no. */
export const authorizationAnswerSchema = z.object({
  authorizationId: authorizationIdSchema,
  access: accessSchema.nullable(),
})
