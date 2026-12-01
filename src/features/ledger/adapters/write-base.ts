import 'server-only'

import { refusalOf, type FluxiClient } from '@/db'
import type { WriteFailureReason } from '@/features/ledger/core/action-result'
import type { SeriesState } from '@/features/ledger/core/scoped-edit'
import { viewerDb } from '@/lib/db'
import { PG_FOREIGN_KEY_VIOLATION } from '@cbrl/supabase'
import { entryFromRow, loadEntryRows, toOverride, toPart } from './ledger.repo'
import type { Scope } from './scope-filter'

/** Shared plumbing of the ledger write adapters (results, refusals, the series being edited). */

export type WriteFailure = WriteFailureReason
/** `undo`: the token of the action's "Desfazer" (see `undo.write.ts`), when it is undoable. */
export type WriteResult = { ok: true; undo?: string } | { ok: false; reason: WriteFailure }

/** The session client for `scope`'s user (RLS keeps every statement to their rows). */
export const db = (scope: Scope): Promise<FluxiClient> => viewerDb(scope.userId)
export const ok: WriteResult = { ok: true }
export const undoable = (undo: string): WriteResult => ({ ok: true, undo })
export const fail = (reason: WriteFailure): WriteResult => ({ ok: false, reason })

/** Every reason an RPC may refuse with (SQLSTATE P0001, see `refusalOf`). */
const REFUSALS: readonly WriteFailure[] = [
  'not_found',
  'invalid_reference',
  'no_occurrence',
  'over_budget',
  'stale',
]

/**
 * Runs `write`, mapping a composite-FK refusal to `invalid_reference`, an RPC
 * refusal to its reason and a {@link ScopeError} to its reason.
 */
export async function guarded<T extends WriteResult>(
  write: () => Promise<T>,
): Promise<T | WriteResult> {
  try {
    return await write()
  } catch (error) {
    if (isForeignKeyViolation(error)) return fail('invalid_reference')
    if (error instanceof ScopeError) return fail(error.reason)
    const refusal = refusalOf(error, REFUSALS)
    if (refusal !== null) return fail(refusal)
    throw error
  }
}

function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PG_FOREIGN_KEY_VIOLATION
  )
}

/** Aborts a write with a domain failure before anything is written. */
export class ScopeError extends Error {
  constructor(readonly reason: WriteFailure) {
    super(reason)
  }
}

/** A series as read for an edit, with the version the edit must still find (`apply_entry_changes`). */
export type LoadedSeries = SeriesState & { updatedAt: string }

/** The entry, its parts and every override; null when it is not the scope's. */
export async function loadSeries(
  client: FluxiClient,
  scope: Scope,
  entryId: string,
): Promise<LoadedSeries | null> {
  const [row] = await loadEntryRows(client, scope, (q) => q.eq('id', entryId))
  if (row === undefined) return null
  const [parts, overrides] = await Promise.all([
    client
      .from('entry_parts')
      .select('*')
      .eq('space_id', scope.spaceId)
      .eq('entry_id', entryId)
      .order('sort')
      .order('id'),
    client
      .from('entry_overrides')
      .select('*')
      .eq('space_id', scope.spaceId)
      .eq('entry_id', entryId)
      .order('month'),
  ])
  if (parts.error) throw parts.error
  if (overrides.error) throw overrides.error
  return {
    entry: entryFromRow(row),
    parts: parts.data.map(toPart),
    overrides: overrides.data.map(toOverride),
    updatedAt: row.updated_at,
  }
}
