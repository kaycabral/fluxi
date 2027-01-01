/**
 * What a person lets an agent do. `operate` is apart from the other two: it
 * runs the system, only for who runs Fluxi, and reaches no one's money.
 */
export const AGENT_ACCESS = ['read', 'write', 'operate'] as const
export type AgentAccess = (typeof AGENT_ACCESS)[number]

/**
 * The clients in Supabase Auth, one for each server. The
 * database knows the second by this name too (`agent_client_runs_system`).
 */
export const PERSONAL_CLIENT = 'Fluxi'
export const ADMIN_CLIENT = 'Fluxi Admin'

/**
 * What may be allowed to a client: the system only to its own, the money only
 * to the others. The page offers no more, and the database refuses the rest.
 */
export const accessesFor = (clientName: string): readonly [AgentAccess, ...AgentAccess[]] =>
  clientName === ADMIN_CLIENT ? ['operate'] : ['read', 'write']

export const ACCESS_LABELS: Record<AgentAccess, { name: string; about: string }> = {
  read: {
    name: 'Só consultar',
    about: 'Vê saldos, transações, orçamento, objetivos e patrimônio. Não muda nada.',
  },
  write: {
    name: 'Consultar e alterar',
    about: 'Também cria, edita, exclui e marca transações como pagas.',
  },
  operate: {
    name: 'Administrar o sistema',
    about: 'Saúde, conexões e qualidade, só em contagens. Não vê o dinheiro de ninguém, nem o seu.',
  },
}

export function isAgentAccess(value: unknown): value is AgentAccess {
  return AGENT_ACCESS.some((access) => access === value)
}

/**
 * Where the answer of an authorization goes, as a person can judge it: the
 * name an agent gives itself proves nothing, the address does.
 */
export function returnsTo(redirectUri: string): string {
  const uri = URL.canParse(redirectUri) ? new URL(redirectUri) : null
  if (uri === null) return redirectUri
  if (['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname)) {
    return 'um programa neste aparelho'
  }
  return uri.host || uri.protocol.replace(':', '')
}

/**
 * Whether the browser may be sent to `uri`: an agent registers its own address,
 * and one that runs as code here would act as the person.
 */
export function isSafeReturn(uri: string): boolean {
  if (!URL.canParse(uri)) return false
  return !['javascript:', 'data:', 'vbscript:', 'blob:', 'file:'].includes(new URL(uri).protocol)
}

/** Claude's own "add a connector" screen with Fluxi filled in; the person confirms there. */
export function claudeConnectorLink(supabaseUrl: string): string {
  const filled = new URLSearchParams({
    modal: 'add-custom-connector',
    connectorName: 'Fluxi',
    connectorUrl: `${supabaseUrl}/functions/v1/mcp`,
  })
  return `https://claude.ai/customize/connectors?${filled}`
}
