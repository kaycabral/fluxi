'use server'

import { loadLedgerData } from '@/features/ledger/adapters/views'
import { SESSION_EXPIRED } from '@/features/ledger/core/action-result'
import { isoDayOf } from '@/features/ledger/core/format'
import type { LedgerData } from '@/features/ledger/core/view'
import { getServerScope } from '@/features/spaces/adapters/scope'
import type { Read } from './categorize'

/** Every month the database can hold, as on "Transações". */
const ALL_TIME = { from: '1900-01', to: '9999-12' }

/**
 * The whole ledger of the session's space, for the ⌘K palette to search on
 * the client (as "Transações" does): asked once per opening, no input.
 */
export async function searchLedgerAction(): Promise<Read<{ data: LedgerData; today: string }>> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const today = isoDayOf(new Date())
  const data = await loadLedgerData(scope, ALL_TIME, today)
  return data.ok
    ? { ok: true, data: { data: data.data, today } }
    : { ok: false, error: 'Não deu para carregar as transações.' }
}
