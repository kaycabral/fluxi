'use server'

import { entries } from '@/features/ledger/adapters/entries.use-cases'
import { forgetUndo } from '@/features/ledger/adapters/undo.write'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { undoSchema } from '@/features/ledger/core/schemas'
import { asViewer } from '@/features/spaces/adapters/as-viewer'
import { getServerScope } from '@/features/spaces/adapters/scope'

/**
 * "Desfazer" (toast button, Z or Ctrl+Z). Inputs are `unknown` (public POST
 * endpoints); the token only ever reaches the session user's own record.
 */

export async function undoAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.undo, input)
}

/** The toast closed without "Desfazer": drop the record now instead of at its expiry. */
export async function forgetUndoAction(input: unknown): Promise<void> {
  const scope = await getServerScope()
  const parsed = undoSchema.safeParse(input)
  if (!scope || !parsed.success) return
  await forgetUndo(scope, parsed.data.token)
}
