'use server'

import { entries } from '@/features/ledger/adapters/entries.use-cases'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { asViewer } from '@/features/spaces/adapters/as-viewer'

/** "Pago/recebido" writes of the app: the use cases, as who is signed in. */

export async function markPaidAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.markPaid, input)
}

export async function unmarkPaidAction(input: unknown): Promise<ActionResult> {
  return asViewer(entries.unmarkPaid, input)
}
