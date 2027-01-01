'use server'

import { organize } from '@/features/ledger/adapters/organize.use-cases'
import { findSamePartyEntries, type SamePartyResult } from '@/features/ledger/adapters/rename.write'
import { SESSION_EXPIRED, type ActionResult } from '@/features/ledger/core/action-result'
import { firstIssue, samePartySchema } from '@/features/ledger/core/schemas'
import { asViewer } from '@/features/spaces/adapters/as-viewer'
import { getServerScope } from '@/features/spaces/adapters/scope'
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
  return asViewer(organize.rename, input)
}

/** "Dar nome": who the CPF of this entry is, on every transaction with them. */
export async function namePersonAction(input: unknown): Promise<ActionResult> {
  return asViewer(organize.namePerson, input)
}

/** "Usar nas próximas": the category the party's next bank entries are born with. */
export async function rememberPartyCategoryAction(input: unknown): Promise<ActionResult> {
  return asViewer(organize.rememberPartyCategory, input, { refresh: false })
}
