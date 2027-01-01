'use server'

import { linkFeedAccountSchema, renameFeedAccountSchema } from '@/features/bank-feed/core/mapping'
import { loadManagedAccounts } from '@/features/ledger/adapters/managed-accounts'
import {
  failureResult,
  SESSION_EXPIRED,
  type ActionResult,
} from '@/features/ledger/core/action-result'
import { isoDayOf } from '@/features/ledger/core/format'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import { firstIssue } from '@/features/ledger/core/schemas'
import type { Bank } from '@/features/ledger/core/types'
import { linkFeedAccount, renameFeedAccount } from '@/features/spaces/adapters/feed-mapping'
import { mergeAccounts, previewMerge } from '@/features/spaces/adapters/merge.write'
import { storedPluggyAccess } from '@/features/spaces/adapters/pluggy-access'
import { getServerScope } from '@/features/spaces/adapters/scope'
import {
  archiveSpace,
  assignFeedItem,
  createSpace,
  listFeedItems,
  listSpaces,
  resolveScope,
  updateSpace,
  type FeedItem,
} from '@/features/spaces/adapters/space.repo'
import { mergeAccountsSchema } from '@/features/spaces/core/merge'
import { accessStateOf, type PluggyAccessState } from '@/features/spaces/core/pluggy-access'
import {
  assignFeedItemSchema,
  connectionsOfSpace,
  createSpaceSchema,
  destinationsOf,
  SPACE_COOKIE,
  spaceIdSchema,
  updateSpaceSchema,
  type Space,
} from '@/features/spaces/core/space'
import { getServerUser } from '@/lib/auth/server'
import { viewerToday } from '@/lib/viewer-day'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { randomUUID } from 'node:crypto'

/**
 * Space actions (switcher, "Novo espaço", archive, bank connections). Inputs
 * are `unknown` (public POST endpoints) and re-validated; the user always comes
 * from the session and every space id is matched against the user's own.
 */

const NOT_FOUND: ActionResult = { ok: false, error: 'Espaço não encontrado.' }

async function rememberSpace(spaceId: string | null): Promise<void> {
  const store = await cookies()
  if (spaceId === null) {
    store.delete({ name: SPACE_COOKIE, path: '/' })
    return
  }
  store.set(SPACE_COOKIE, spaceId, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  })
}

function refreshed(): ActionResult {
  revalidatePath('/(signed-in)', 'layout')
  return { ok: true }
}

/** Make one of the user's active spaces the current one. */
export async function switchSpaceAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = spaceIdSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const scope = await resolveScope(user.id, parsed.data)
  if (scope.spaceId !== parsed.data) return NOT_FOUND
  await rememberSpace(scope.spaceId)
  return refreshed()
}

/** Create a space (any name and icon; seeded with the default budget groups, budget version and categories) and switch to it. */
export async function createSpaceAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = createSpaceSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const id = randomUUID()
  await createSpace(user.id, { id, ...parsed.data })
  await rememberSpace(id)
  return refreshed()
}

/** "Editar espaço…": rename one of the user's spaces and change its icon. */
export async function updateSpaceAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = updateSpaceSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  if (!(await updateSpace(user.id, parsed.data))) return NOT_FOUND
  return refreshed()
}

/** Archive a non-personal space (hidden, data kept); back to the personal space if it was current. */
export async function archiveSpaceAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = spaceIdSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  if (!(await archiveSpace(user.id, parsed.data))) return NOT_FOUND
  const current = (await cookies()).get(SPACE_COOKIE)?.value
  if (current === parsed.data) await rememberSpace(null)
  return refreshed()
}

const WRONG_SPACE =
  'Esta conexão não pode ir para esse espaço: empresa e pessoa física ficam separadas.'

/**
 * Route a bank connection to one of the user's spaces it may be in
 * (`destinationsOf`; null = stop syncing it).
 */
export async function assignFeedItemAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = assignFeedItemSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const { itemId, spaceId } = parsed.data
  if (spaceId !== null) {
    const [all, spaces] = await Promise.all([listFeedItems(user.id), listSpaces(user.id)])
    const connection = all.find((c) => c.itemId === itemId)
    const allowed = connection === undefined ? [] : destinationsOf(connection, all, spaces)
    if (!allowed.some((s) => s.id === spaceId)) return { ok: false, error: WRONG_SPACE }
  }
  if (!(await assignFeedItem(user.id, itemId, spaceId, isoDayOf(new Date())))) {
    return { ok: false, error: 'Conexão ou espaço inválido.' }
  }
  return refreshed()
}

/** "Usar no Fluxi": gives a bank feed account that feeds none a Fluxi account of its own. */
export async function linkFeedAccountAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = linkFeedAccountSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const result = await linkFeedAccount(user.id, parsed.data.feedAccountId, isoDayOf(new Date()))
  if (!result.ok) return { ok: false, error: NO_BANK_ACCOUNT }
  return refreshed()
}

/** "Renomear" a bank account that feeds no Fluxi account. */
export async function renameFeedAccountAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = renameFeedAccountSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const result = await renameFeedAccount(user.id, parsed.data)
  if (!result.ok) return { ok: false, error: NO_BANK_ACCOUNT }
  return refreshed()
}

const NO_BANK_ACCOUNT = 'Conta do banco não encontrada. Atualize e tente de novo.'

export type MergePreview =
  { ok: true; moved: number; dropped: number } | { ok: false; error: string }

/** What "Juntar" is about to do, for its confirmation. */
export async function previewMergeAction(input: unknown): Promise<MergePreview> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = mergeAccountsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const preview = await previewMerge(user.id, parsed.data)
  return preview === null ? { ok: false, error: NO_BANK_ACCOUNT } : { ok: true, ...preview }
}

/** "Juntar": what was kept by hand moves into the bank's account and the hand-made one is deleted. */
export async function mergeAccountsAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = mergeAccountsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const result = await mergeAccounts(user.id, parsed.data)
  if (!result.ok) return failureResult(result.reason)
  return refreshed()
}

export type ConnectionsData = {
  /** The connections of the current space ({@link connectionsOfSpace}). */
  connections: (FeedItem & { destinations: string[] })[]
  /** Every space: a connection may be moved to any active one. */
  spaces: Space[]
  banks: Bank[]
  /** Fluxi accounts of the current space, archived ones included. */
  accounts: ManagedAccount[]
  /** With which Pluggy access the user's banks are read. */
  access: PluggyAccessState
}

/** "Configurações → Conexões e contas" (loaded when the settings modal opens): only what is in the current space. */
export async function loadConnectionsAction(): Promise<
  { ok: true; data: ConnectionsData } | { ok: false; error: string }
> {
  const scope = await getServerScope()
  if (!scope) return { ok: false, error: SESSION_EXPIRED }
  const { userId, spaceId, spaces } = scope
  const [connections, stored, managed] = await Promise.all([
    listFeedItems(userId),
    storedPluggyAccess(userId),
    loadManagedAccounts(scope, await viewerToday()),
  ])
  return {
    ok: true,
    data: {
      connections: connectionsOfSpace(connections, spaces, spaceId).map((c) => ({
        ...c,
        destinations: destinationsOf(c, connections, spaces).map((s) => s.id),
      })),
      spaces,
      ...managed,
      access: accessStateOf(stored, connections.length > 0),
    },
  }
}
