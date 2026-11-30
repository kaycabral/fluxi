'use server'

import { mapFeedAccountSchema } from '@/features/bank-feed/core/mapping'
import { SESSION_EXPIRED, type ActionResult } from '@/features/ledger/core/action-result'
import { isoDayOf } from '@/features/ledger/core/format'
import { firstIssue } from '@/features/ledger/core/schemas'
import { mapFeedAccount } from '@/features/spaces/adapters/feed-mapping'
import {
  archiveSpace,
  assignFeedItem,
  createSpace,
  listFeedItems,
  listMappableAccounts,
  listSpaces,
  resolveScope,
  updateSpace,
  type FeedItem,
  type MappableAccount,
} from '@/features/spaces/adapters/space.repo'
import {
  assignFeedItemSchema,
  createConnectionSpaceSchema,
  createSpaceSchema,
  SPACE_COOKIE,
  spaceIdSchema,
  updateSpaceSchema,
  type Space,
} from '@/features/spaces/core/space'
import { getServerUser } from '@/lib/auth/server'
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

/** Route a bank connection to one of the user's spaces (null = stop syncing it). */
export async function assignFeedItemAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = assignFeedItemSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const { itemId, spaceId } = parsed.data
  if (!(await assignFeedItem(user.id, itemId, spaceId, isoDayOf(new Date())))) {
    return { ok: false, error: 'Conexão ou espaço inválido.' }
  }
  return refreshed()
}

/**
 * "Criar espaço “…”" on an unassigned company connection (Conexões): create
 * the space (icon "Empresa") and route the connection to it, as a manual
 * choice. The current space does not change (the user is in the settings).
 */
export async function createConnectionSpaceAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = createConnectionSpaceSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const { itemId, name } = parsed.data
  const connection = (await listFeedItems(user.id)).find((c) => c.itemId === itemId)
  if (connection === undefined || connection.spaceId !== null) {
    return { ok: false, error: 'Conexão inválida. Atualize e tente de novo.' }
  }
  const id = randomUUID()
  await createSpace(user.id, { id, name, icon: 'building-2' })
  if (!(await assignFeedItem(user.id, itemId, id, isoDayOf(new Date())))) {
    return { ok: false, error: 'Conexão ou espaço inválido.' }
  }
  return refreshed()
}

/**
 * "Conta no Fluxi" of a bank feed account: map it (to an account of the
 * connection's space or a new one) or unmap it; the space is materialized
 * right away. Changing a mapping deletes what that feed account had created.
 */
export async function mapFeedAccountAction(input: unknown): Promise<ActionResult> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const parsed = mapFeedAccountSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const result = await mapFeedAccount(user.id, parsed.data, isoDayOf(new Date()))
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === 'not_found'
          ? 'Conta do banco não encontrada. Atualize e tente de novo.'
          : 'Escolha uma conta ativa do mesmo espaço e de um tipo compatível.',
    }
  }
  return refreshed()
}

export type ConnectionsData = {
  connections: FeedItem[]
  spaces: Space[]
  /** Active fluxi accounts of every space, for "Conta no Fluxi". */
  accounts: MappableAccount[]
}

/** "Configurações → Conexões" (loaded when the settings modal opens): the user's connections and spaces. */
export async function loadConnectionsAction(): Promise<
  { ok: true; data: ConnectionsData } | { ok: false; error: string }
> {
  const user = await getServerUser()
  if (!user) return { ok: false, error: SESSION_EXPIRED }
  const [connections, spaces, accounts] = await Promise.all([
    listFeedItems(user.id),
    listSpaces(user.id),
    listMappableAccounts(user.id),
  ])
  return { ok: true, data: { connections, spaces, accounts } }
}
