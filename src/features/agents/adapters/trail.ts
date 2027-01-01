import { refusalOf, type FluxiClient } from '@/db'
import { isAgentAccess, type AgentAccess } from '@/features/agents/core/access'

/**
 * The calls of the agents in the database (`*_agents`): opening one checks
 * what the person allows, records it, and is what lets the agent's token read
 * or change anything at all. `admin` holds the secret key.
 */

export type Outcome = 'ok' | 'refused' | 'failed'

const REFUSALS = {
  agent_not_allowed: 'Este agente não está mais conectado à conta.',
  agent_other_server: 'Este agente foi autorizado para o outro servidor do Fluxi.',
  agent_read_only: 'Este agente só pode consultar. Para mudar isso, conecte-o de novo.',
  agent_too_many: 'Chamadas demais em um minuto. Espere um pouco e tente de novo.',
} as const

export class CallRefused extends Error {}

export async function accessOf(
  admin: FluxiClient,
  userId: string,
  clientId: string,
): Promise<AgentAccess | null> {
  const { data, error } = await admin.rpc('agent_access', { p_user: userId, p_client: clientId })
  if (error) throw error
  return isAgentAccess(data) ? data : null
}

/** Opens a call; the answer is what its requests must carry. */
export async function startCall(
  admin: FluxiClient,
  call: { userId: string; clientId: string; tool: string; access: AgentAccess },
): Promise<string> {
  const { data, error } = await admin.rpc('agent_call_start', {
    p_user: call.userId,
    p_client: call.clientId,
    p_tool: call.tool,
    p_access: call.access,
  })
  if (error === null) return data
  const reason = refusalOf(error, [
    'agent_not_allowed',
    'agent_other_server',
    'agent_read_only',
    'agent_too_many',
  ])
  if (reason === null) throw error
  throw new CallRefused(REFUSALS[reason])
}

export async function endCall(admin: FluxiClient, nonce: string, outcome: Outcome): Promise<void> {
  const { error } = await admin.rpc('agent_call_end', { p_nonce: nonce, p_outcome: outcome })
  if (error) throw error
}
