import 'server-only'

import { failureResult, type ActionResult } from '@/features/ledger/core/action-result'
import { firstIssue } from '@/features/ledger/core/schemas'
import type { z } from 'zod'
import type { Scope } from './scope-filter'
import type { WriteResult } from './write-base'

/**
 * A use case: one thing that can be done, the same for whoever asks. The app
 * (server actions, `asViewer`) and the user's agents (`features/agents`) call
 * the same ones; each only says who is calling.
 */

/** Who asks, already verified: never from the input. `today` is theirs, `YYYY-MM-DD`. */
export type Caller = { scope: Scope; today: string }

/** `input` is whatever was sent: validated here, not by the caller. */
export type UseCase<R extends ActionResult = ActionResult> = (
  caller: Caller,
  input: unknown,
) => Promise<R | Extract<ActionResult, { ok: false }>>

/** A use case that validates its input, writes and says how it went. */
export function write<S extends z.ZodType>(
  schema: S,
  run: (caller: Caller, input: z.output<S>) => Promise<WriteResult | ActionResult>,
): UseCase {
  return async (caller, input) => {
    const parsed = schema.safeParse(input)
    if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
    return outcome(await run(caller, parsed.data))
  }
}

export function outcome(result: WriteResult | ActionResult): ActionResult {
  return 'reason' in result ? failureResult(result.reason) : result
}
