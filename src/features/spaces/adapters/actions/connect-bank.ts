'use server'

import {
  accessSchema,
  bringAnswerSchema,
  connectTokenSchema,
  itemIdSchema,
  type BringRefusal,
  type ConnectRequest,
} from '@/features/bank-feed/core/connect'
import { connectionInstitution } from '@/features/bank-feed/core/institution'
import { SESSION_EXPIRED, type ActionResult } from '@/features/ledger/core/action-result'
import { firstIssue } from '@/features/ledger/core/schemas'
import { removePluggyAccess } from '@/features/spaces/adapters/pluggy-access'
import { getServerScope } from '@/features/spaces/adapters/scope'
import { listFeedItems } from '@/features/spaces/adapters/space.repo'
import { getServerUser } from '@/lib/auth/server'
import { viewerDb } from '@/lib/db'
import { logger } from '@cbrl/log'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { z } from 'zod'

/**
 * "Nova conexão": Pluggy's window over the app. The app holds no Pluggy
 * credential: the `pluggy-sync` function, called with the user's own session,
 * decides who may connect and hands out the token.
 */

const FAILED = 'Não foi possível falar com a Pluggy. Tente de novo em instantes.'

async function askFunction(userId: string, body: ConnectRequest): Promise<unknown> {
  const db = await viewerDb(userId)
  const answer: { data: unknown; error: unknown } = await db.functions.invoke('pluggy-sync', {
    body,
  })
  if (answer.error instanceof Error) throw answer.error
  return answer.data
}

/** Where Pluggy sends phones back: the connections, on this very site (https only). */
async function returnAddress(): Promise<string | undefined> {
  const origin = (await headers()).get('origin')
  return origin?.startsWith('https://') ? `${origin}/painel/conexoes` : undefined
}

export async function startConnectionAction(): Promise<
  { ok: true; token: string } | { ok: false; error: string }
> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  try {
    const answer = await askFunction(user.id, { ask: 'token', returnTo: await returnAddress() })
    return { ok: true, token: connectTokenSchema.parse(answer).token }
  } catch (error) {
    logger.error('bank connect token failed', { err: error })
    return { ok: false, error: FAILED }
  }
}

/** Remembers the connection just made, for the sync. */
export async function rememberConnectionAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const itemId = z.uuid().safeParse(input)
  if (!itemId.success) return { ok: false, error: FAILED }
  try {
    await askFunction(user.id, { ask: 'remember', itemId: itemId.data })
    return { ok: true }
  } catch (error) {
    logger.error('bank connection not remembered', { err: error })
    return { ok: false, error: FAILED }
  }
}

const REFUSALS: Record<BringRefusal, string> = {
  'access refused':
    'A Pluggy não aceitou essa chave. Confira o Client ID e o Client Secret, ou gere outro no Passport.',
  'bank not found':
    'A Pluggy não encontrou esse banco com a sua chave. Veja no Passport se ele está “Disponível na API” e copie o código de novo.',
  'no access': 'Cadastre a sua chave do Passport antes de conectar outro banco.',
}

async function askOwn(userId: string, body: ConnectRequest): Promise<ActionResult> {
  try {
    const answer = bringAnswerSchema.parse(await askFunction(userId, body))
    if (!answer.ok) return { ok: false, error: REFUSALS[answer.error] }
    revalidatePath('/(signed-in)', 'layout')
    return { ok: true }
  } catch (error) {
    // Never the input: it holds the user's credentials.
    logger.error('own pluggy access failed', { err: error })
    return { ok: false, error: FAILED }
  }
}

/**
 * The user's own access from the Pluggy Passport, with its first bank. It only
 * passes through here: the function checks it with Pluggy and seals it.
 */
export async function bringPluggyAccessAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = accessSchema.extend({ itemId: itemIdSchema }).safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const { itemId, ...access } = parsed.data
  return askOwn(user.id, { ask: 'bring', access, itemId })
}

/** Another bank of the access the user already brought. */
export async function addOwnBankAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const itemId = itemIdSchema.safeParse(input)
  if (!itemId.success) return { ok: false, error: firstIssue(itemId.error) }
  return askOwn(user.id, { ask: 'add', itemId: itemId.data })
}

export async function removePluggyAccessAction(): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  try {
    await removePluggyAccess(user.id)
    return { ok: true }
  } catch (error) {
    logger.error('own pluggy access not removed', { err: error })
    return { ok: false, error: 'Não foi possível remover a chave. Tente de novo.' }
  }
}

/** Where a connection landed: its bank and its space (null = the current one). */
export type Arrival = { bank: string; otherSpace: string | null }

/** The connection just made, once the sync has read it; null until then. */
export async function findConnectionAction(input: unknown): Promise<Arrival | null> {
  const scope = await getServerScope()
  const itemId = z.uuid().safeParse(input)
  if (!scope || !itemId.success) return null
  const found = (await listFeedItems(scope.userId)).find((c) => c.itemId === itemId.data)
  if (found === undefined || found.status.checkedAt === null) return null
  revalidatePath('/(signed-in)', 'layout')
  const names = found.feedAccounts.map((f) => f.name)
  const holders = found.feedAccounts.map((f) => f.holderType ?? null)
  const space = scope.spaces.find((s) => s.id === found.spaceId)
  return {
    bank: connectionInstitution(names, found.label, holders) ?? 'Banco',
    otherSpace: space === undefined || space.id === scope.spaceId ? null : space.name,
  }
}
