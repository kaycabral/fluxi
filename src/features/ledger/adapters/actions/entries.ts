'use server'

import {
  changeOccurrenceDay,
  createEntry,
  deleteEntry,
  flipBankEntrySign,
  updateEntry,
  type WriteResult,
} from '@/features/ledger/adapters/ledger.write'
import {
  failureResult,
  SESSION_EXPIRED,
  type ActionResult,
} from '@/features/ledger/core/action-result'
import { isoDayOf } from '@/features/ledger/core/format'
import {
  changeDaySchema,
  createEntrySchema,
  deleteEntrySchema,
  firstIssue,
  flipBankSignSchema,
  updateEntrySchema,
} from '@/features/ledger/core/schemas'
import { getServerScope } from '@/features/spaces/adapters/scope'
import { revalidatePath } from 'next/cache'

/**
 * Entry writes. Inputs are `unknown` on purpose: a server action is a public
 * POST endpoint, so everything is re-validated here and the user always comes
 * from the session, never from the payload.
 */

function done(result: WriteResult): ActionResult {
  if (!result.ok) return failureResult(result.reason)
  revalidatePath('/(signed-in)', 'layout')
  return result.undo === undefined ? { ok: true } : { ok: true, undo: result.undo }
}

export async function createEntryAction(input: unknown): Promise<ActionResult> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = createEntrySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  return done(await createEntry(scope, parsed.data.id, parsed.data.fields))
}

export async function updateEntryAction(input: unknown): Promise<ActionResult> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = updateEntrySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const { entryId, month, scope: editScope, fields } = parsed.data
  return done(
    await updateEntry(scope, entryId, fields, month === null ? null : { month, scope: editScope }),
  )
}

export async function deleteEntryAction(input: unknown): Promise<ActionResult> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = deleteEntrySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const { entryId, month, scope: editScope } = parsed.data
  return done(
    await deleteEntry(scope, entryId, month === null ? null : { month, scope: editScope }),
  )
}

export async function changeDayAction(input: unknown): Promise<ActionResult> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = changeDaySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  return done(await changeOccurrenceDay(scope, parsed.data))
}

/** "Inverter entrada/saída" of a bank entry the bank reported in the wrong direction. */
export async function flipBankSignAction(input: unknown): Promise<ActionResult> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const parsed = flipBankSignSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  return done(await flipBankEntrySign(scope, parsed.data.entryId, isoDayOf(new Date())))
}
