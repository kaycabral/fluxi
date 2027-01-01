'use server'

import { entries } from '@/features/ledger/adapters/entries.use-cases'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { asViewer } from '@/features/spaces/adapters/as-viewer'

/** Entry writes of the app: the use cases, as who is signed in. */

export async function createEntryAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.create, input)
}

export async function updateEntryAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.update, input)
}

export async function deleteEntryAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.delete, input)
}

export async function changeDayAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.changeDay, input)
}

export async function flipBankSignAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.flipBankSign, input)
}
