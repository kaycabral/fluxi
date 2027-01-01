import 'server-only'

import type { UseCase } from '@/features/ledger/adapters/use-case'
import { SESSION_EXPIRED, type ActionResult } from '@/features/ledger/core/action-result'
import { viewerToday } from '@/lib/viewer-day'
import { revalidatePath } from 'next/cache'
import { getServerScope } from './scope'

type Failure = Extract<ActionResult, { ok: false }>

/**
 * Runs a use case as who is signed in, in the active space, and refreshes the
 * screens. What a server action is: a public POST endpoint, so who is asking
 * always comes from the session, never from the payload.
 */
export async function asViewer<R extends ActionResult>(
  useCase: UseCase<R>,
  input: unknown,
  { refresh = true }: { refresh?: boolean } = {},
): Promise<R | Failure> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const result = await useCase({ scope, today: await viewerToday() }, input)
  if (result.ok && refresh) revalidatePath('/(signed-in)', 'layout')
  return result
}
