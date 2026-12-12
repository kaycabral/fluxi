'use server'

import {
  bankRefreshAvailableAt,
  requestBankRefresh,
} from '@/features/bank-feed/adapters/refresh.repo'
import { getServerUser } from '@/lib/auth/server'

export type RefreshResult =
  | { ok: true; availableAt: string | null }
  | { ok: false; error: string; availableAt: string | null }

/** "Atualizar saldo de hoje": asks the bank sync to run now (throttled in the database). */
export async function refreshBankBalancesAction(): Promise<RefreshResult> {
  const user = await getServerUser()
  if (user === null)
    return { ok: false, error: 'Sua sessão expirou. Entre de novo.', availableAt: null }
  const result = await requestBankRefresh(user.id)
  if (result.ok) return result
  return {
    ok: false,
    error:
      result.refusal === 'no bank connection'
        ? 'Nenhum banco conectado.'
        : 'Não foi possível atualizar agora.',
    availableAt: await bankRefreshAvailableAt(user.id),
  }
}
