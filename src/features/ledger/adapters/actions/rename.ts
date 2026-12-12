'use server'

import {
  findSamePartyEntries,
  rememberPartyCategory,
  renameEntries,
  type SamePartyResult,
} from '@/features/ledger/adapters/rename.write'
import {
  failureResult,
  SESSION_EXPIRED,
  type ActionResult,
} from '@/features/ledger/core/action-result'
import {
  firstIssue,
  rememberPartyCategorySchema,
  renameEntriesSchema,
  samePartySchema,
} from '@/features/ledger/core/schemas'
import { getServerScope } from '@/features/spaces/adapters/scope'
import { revalidatePath } from 'next/cache'
import type { Read } from './categorize'

/**
 * "Rename once, for the same party". Inputs are `unknown` (public POST
 * endpoints): re-validated here, scope always from the session.
 */

/** Bank entries certainly with the same company or person as `entryId`. */
export async function findSamePartyAction(input: unknown): Promise<Read<SamePartyResult>> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = samePartySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const found = await findSamePartyEntries(scope, parsed.data.entryId)
  return found === null
    ? { ok: false, error: 'Transação não encontrada.' }
    : { ok: true, data: found }
}

/** One name on several entries (optionally remembered for the party's next ones). */
export async function renameEntriesAction(input: unknown): Promise<ActionResult> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = renameEntriesSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const result = await renameEntries(scope, parsed.data)
  if (!result.ok) return failureResult(result.reason)
  revalidatePath('/(signed-in)', 'layout')
  return { ok: true }
}

/** "Usar nas próximas": the category the party's next bank entries are born with. */
export async function rememberPartyCategoryAction(input: unknown): Promise<ActionResult> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = rememberPartyCategorySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const result = await rememberPartyCategory(scope, parsed.data)
  if (!result.ok) return failureResult(result.reason)
  return { ok: true }
}
