import 'server-only'

import { getServerScope, type ServerScope } from '@/features/spaces/adapters/scope'
import { viewerToday } from '@/lib/viewer-day'
import { redirect } from 'next/navigation'

/**
 * The scope of a painel page: the signed-in user and the active space (the
 * layout already redirects without a session; this narrows the type).
 */
export async function requirePainelScope(): Promise<ServerScope> {
  const scope = await getServerScope()
  if (!scope) redirect('/login?next=%2Fpainel')
  return scope
}

/** The viewer's today as `YYYY-MM-DD`. */
export function todayIso(): Promise<string> {
  return viewerToday()
}
