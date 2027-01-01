'use server'

import {
  findSimilarBankEntries,
  listRules,
  type CategorizationRule,
  type SimilarResult,
} from '@/features/ledger/adapters/categorize.write'
import { organize } from '@/features/ledger/adapters/organize.use-cases'
import { SESSION_EXPIRED, type ActionResult } from '@/features/ledger/core/action-result'
import { firstIssue, similarEntriesSchema } from '@/features/ledger/core/schemas'
import { asViewer } from '@/features/spaces/adapters/as-viewer'
import { getServerScope } from '@/features/spaces/adapters/scope'

/**
 * "Categorize once, replicate". Inputs are `unknown` (public POST endpoints):
 * re-validated here, scope always from the session.
 */

export type Read<T> = { ok: true; data: T } | { ok: false; error: string }

/** Bank entries that look like `entryId` (same normalized description). */
export async function findSimilarAction(input: unknown): Promise<Read<SimilarResult>> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = similarEntriesSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const found = await findSimilarBankEntries(scope, parsed.data.entryId)
  return found === null
    ? { ok: false, error: 'Transação não encontrada.' }
    : { ok: true, data: found }
}

/** Category and/or budget group on several entries (optionally recording a rule). */
export async function categorizeEntriesAction(input: unknown): Promise<ActionResult> {
  return asViewer(organize.categorize, input)
}

export async function loadRulesAction(): Promise<Read<CategorizationRule[]>> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  return { ok: true, data: await listRules(scope) }
}

export async function deleteRuleAction(input: unknown): Promise<ActionResult> {
  return asViewer(organize.deleteRule, input, { refresh: false })
}
