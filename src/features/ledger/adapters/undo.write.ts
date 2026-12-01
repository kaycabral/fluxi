import 'server-only'

import type { Scope } from './scope-filter'
import { db, fail, guarded, ok, type WriteResult } from './write-base'

/**
 * "Desfazer" of the ledger writes, like Google Calendar's: every undoable
 * action records, in its own transaction and before it writes, the rows of the
 * entries it touches (`apply_entry_changes` with `undo`: `to_jsonb`, so every
 * column comes back exactly as it was); undoing (`undo_last_action`) deletes
 * those entries (their parts, overrides and payments go with them by cascade)
 * and puts the recorded rows back.
 *
 * Bank-materialized entries keep their `bank_entry_links`: the undo deletes
 * the entries (their links' `entry_id` goes null, which the materializer
 * would re-create) and then points the recorded links back at the restored rows.
 *
 * Only the last action in a space can be undone (one row per space), and only
 * for 2 minutes: the toast offering it lasts seconds, the rest is slack for a
 * slow network.
 */

/**
 * Undo the user's last action, if `token` is still it and still in the window
 * (`undo_expired` otherwise). The record is consumed: a second undo is refused.
 */
export async function undoLastAction(scope: Scope, token: string): Promise<WriteResult> {
  return guarded(async () => {
    const { data, error } = await (
      await db(scope)
    ).rpc('undo_last_action', {
      p_space_id: scope.spaceId,
      p_token: token,
    })
    if (error) throw error
    return data ? ok : fail('undo_expired')
  })
}

/** Drop the user's undo record once its toast closed unused (`token` guards a newer one). */
export async function forgetUndo(scope: Scope, token: string): Promise<void> {
  const { error } = await (
    await db(scope)
  )
    .from('undo_snapshots')
    .delete()
    .eq('space_id', scope.spaceId)
    .eq('token', token)
  if (error) throw error
}
