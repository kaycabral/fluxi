'use server'

import {
  bankRefreshResult,
  startBankRefresh,
  type RefreshRefusal,
} from '@/features/bank-feed/adapters/refresh.repo'
import { SESSION_EXPIRED } from '@/features/ledger/core/action-result'
import { getServerScope } from '@/features/spaces/adapters/scope'
import { z } from 'zod'

const REFUSAL_LABELS: Record<RefreshRefusal, string> = {
  'no bank connection': 'Nenhum banco conectado.',
  'bank sync not configured': 'A sincronização com os bancos não está configurada.',
  'not signed in': SESSION_EXPIRED,
}
const FAILED = 'Não deu para sincronizar os bancos. Tente de novo daqui a pouco.'

export type StartRefresh = { ok: true; runId: string } | { ok: false; error: string }

/** "Sincronizar bancos": starts a sync, followed with `bankRefreshResultAction`. */
export async function startBankRefreshAction(): Promise<StartRefresh> {
  const scope = await getServerScope()
  if (scope === null) return { ok: false, error: SESSION_EXPIRED }
  const result = await startBankRefresh(scope.userId)
  return result.ok ? result : { ok: false, error: REFUSAL_LABELS[result.refusal] }
}

export type RefreshState = { state: 'running' | 'done' } | { state: 'failed'; error: string }

export async function bankRefreshResultAction(input: unknown): Promise<RefreshState> {
  const scope = await getServerScope()
  if (scope === null) return { state: 'failed', error: SESSION_EXPIRED }
  const runId = z.uuid().safeParse(input)
  const run = runId.success ? await bankRefreshResult(scope.userId, runId.data) : null
  if (run === null) return { state: 'failed', error: FAILED }
  if (!run.done) return { state: 'running' }
  return run.ok ? { state: 'done' } : { state: 'failed', error: FAILED }
}
