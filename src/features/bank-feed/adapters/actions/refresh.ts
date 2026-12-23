'use server'

import {
  bankRefreshResult,
  startBankRefresh,
  type RefreshRefusal,
} from '@/features/bank-feed/adapters/refresh.repo'
import { updateLines } from '@/features/bank-feed/core/health'
import { listSpaceConnections } from '@/features/ledger/adapters/ledger.repo'
import { SESSION_EXPIRED } from '@/features/ledger/core/action-result'
import { getServerScope } from '@/features/spaces/adapters/scope'
import { viewerTimeZone } from '@/lib/viewer-day'
import { z } from 'zod'

const REFUSAL_LABELS: Record<RefreshRefusal, string> = {
  'no bank connection': 'Nenhum banco conectado.',
  'bank sync not configured': 'A sincronização com os bancos não está configurada.',
  'not signed in': SESSION_EXPIRED,
}
const FAILED = 'Não deu para buscar as novidades dos bancos. Tente de novo daqui a pouco.'

export type StartRefresh = { ok: true; runId: string } | { ok: false; error: string }

/** "Buscar novidades dos bancos": starts a sync, followed with `bankRefreshResultAction`. */
export async function startBankRefreshAction(): Promise<StartRefresh> {
  const scope = await getServerScope()
  if (scope === null) return { ok: false, error: SESSION_EXPIRED }
  const result = await startBankRefresh(scope.userId)
  return result.ok ? result : { ok: false, error: REFUSAL_LABELS[result.refusal] }
}

export type RefreshState =
  | { state: 'running' }
  | { state: 'failed'; error: string }
  /** `banks`: when each bank of the space was updated and will be next. */
  | { state: 'done'; created: number; banks: string[] }

export async function bankRefreshResultAction(input: unknown): Promise<RefreshState> {
  const scope = await getServerScope()
  if (scope === null) return { state: 'failed', error: SESSION_EXPIRED }
  const runId = z.uuid().safeParse(input)
  const run = runId.success ? await bankRefreshResult(scope.userId, runId.data) : null
  if (run === null) return { state: 'failed', error: FAILED }
  if (!run.done) return { state: 'running' }
  if (!run.ok) return { state: 'failed', error: FAILED }
  const clock = { now: new Date(), timeZone: await viewerTimeZone() }
  return {
    state: 'done',
    created: run.created,
    banks: updateLines(await listSpaceConnections(scope), clock),
  }
}
