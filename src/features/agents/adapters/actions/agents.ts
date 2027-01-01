'use server'

import {
  allowAgent,
  answerAuthorization,
  disconnectAgent,
  listAgents,
  readAuthorization,
  type ConnectedAgent,
} from '@/features/agents/adapters/agents.repo'
import { claudeConnectorLink } from '@/features/agents/core/access'
import { authorizationAnswerSchema, disconnectAgentSchema } from '@/features/agents/core/schemas'
import { SESSION_EXPIRED } from '@/features/ledger/core/action-result'
import { firstIssue } from '@/features/ledger/core/schemas'
import { getServerUser } from '@/lib/auth/server'
import { requireEnv } from '@cbrl/env'

type Failure = { ok: false; error: string }

const OVER: Failure = {
  ok: false,
  error: 'Este pedido expirou. Conecte de novo a partir do agente.',
}

const UNCONFIRMED: Failure = {
  ok: false,
  error: 'Confirme com o código do seu app autenticador.',
}

/** The consent page's answer; the client is read again from Auth, never taken from the input. */
export async function answerAuthorizationAction(
  input: unknown,
): Promise<{ ok: true; redirectUrl: string } | Failure> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = authorizationAnswerSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const { authorizationId, access } = parsed.data
  const asked = await readAuthorization(user.id, authorizationId)
  if (asked === null) return OVER
  if ('redirectUrl' in asked) return { ok: true, redirectUrl: asked.redirectUrl }
  if (access !== null) {
    const allowed = await allowAgent(user.id, { ...asked, access })
    if (allowed === 403) return UNCONFIRMED
    if (allowed === 404) return OVER
  }
  return {
    ok: true,
    redirectUrl: await answerAuthorization(user.id, authorizationId, access !== null),
  }
}

export type AgentsData = {
  /** Where to connect Claude. */
  claudeLink: string
  agents: ConnectedAgent[]
}

/** Configurações → Agentes de IA. */
export async function loadAgentsAction(): Promise<{ ok: true; data: AgentsData } | Failure> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  return {
    ok: true,
    data: {
      claudeLink: claudeConnectorLink(requireEnv('NEXT_PUBLIC_SUPABASE_URL')),
      agents: await listAgents(user.id),
    },
  }
}

export async function disconnectAgentAction(input: unknown): Promise<{ ok: true } | Failure> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = disconnectAgentSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  await disconnectAgent(user.id, parsed.data.clientId)
  return { ok: true }
}
