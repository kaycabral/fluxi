import 'server-only'

import { rows, type FluxiClient } from '@/db'
import {
  cardStatusOf,
  HOLDER_TYPES,
  type CardStatus,
  type HolderType,
} from '@/features/bank-feed/core/feed'
import type { ConnectionStatus } from '@/features/bank-feed/core/health'
import { statusOfItem } from '@/features/ledger/adapters/connections.repo'
import {
  DEFAULT_SPACE_ICON,
  isSpaceIcon,
  pickActiveSpace,
  type CreateSpaceInput,
  type Scope,
  type Space,
  type SpaceIconKey,
  type UpdateSpaceInput,
} from '@/features/spaces/core/space'
import { viewerDb } from '@/lib/db'

/**
 * The user's spaces and bank connections, through the Data API as the session
 * user: RLS keeps every row to them, so a space id from a cookie or a payload
 * is only ever matched against the user's own spaces. Multi-row changes are
 * SQL functions (`create_space`, `assign_feed_item`), one transaction each.
 */

const db = (userId: string): Promise<FluxiClient> => viewerDb(userId)

export async function listSpaces(userId: string): Promise<Space[]> {
  const client = await db(userId)
  const found = rows(
    await client
      .from('spaces')
      .select('id, name, kind, icon, archived_at')
      .eq('user_id', userId)
      .order('sort')
      .order('created_at'),
  )
  return found.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    // The check constraint only admits known keys; a stray one falls back to the default look.
    icon: isSpaceIcon(r.icon) ? r.icon : fallbackIcon(r.kind),
    archived: r.archived_at !== null,
  }))
}

function fallbackIcon(kind: Space['kind']): SpaceIconKey {
  return kind === 'personal' ? 'user' : DEFAULT_SPACE_ICON
}

/**
 * The user's personal space, created (and seeded) when missing — the auth
 * trigger always creates it, so this only heals an unexpected gap
 * (`ensure_own_personal_space`: always the session user's).
 */
export async function ensurePersonalSpace(userId: string): Promise<string> {
  const client = await db(userId)
  return rows(await client.rpc('ensure_own_personal_space'))
}

/**
 * Create a (non-personal) space and seed its defaults (budget groups, budget
 * version, categories, settings) atomically (`create_space`). A replay of the
 * same id is a no-op.
 */
export async function createSpace(
  userId: string,
  input: Pick<CreateSpaceInput, 'name'> & { id: string; icon?: SpaceIconKey },
): Promise<void> {
  const client = await db(userId)
  const { error } = await client.rpc('create_space', {
    p_id: input.id,
    p_name: input.name,
    p_icon: input.icon ?? DEFAULT_SPACE_ICON,
  })
  if (error) throw error
}

/** Rename one of the user's spaces and change its icon (the personal one included). */
export async function updateSpace(
  userId: string,
  { id: spaceId, name, icon }: UpdateSpaceInput,
): Promise<boolean> {
  const client = await db(userId)
  const found = rows(
    await client
      .from('spaces')
      .update({ name, icon })
      .eq('id', spaceId)
      .eq('user_id', userId)
      .select('id'),
  )
  return found.length > 0
}

/** Archive a (non-personal) space: hidden from the switcher, data kept. */
export async function archiveSpace(userId: string, spaceId: string): Promise<boolean> {
  const client = await db(userId)
  const [space] = rows(
    await client
      .from('spaces')
      .select('id, archived_at')
      .eq('id', spaceId)
      .eq('user_id', userId)
      .neq('kind', 'personal'),
  )
  if (space === undefined) return false
  // Keep the original archive time when it is archived already.
  if (space.archived_at !== null) return true
  const updated = rows(
    await client
      .from('spaces')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', spaceId)
      .eq('user_id', userId)
      .neq('kind', 'personal')
      .select('id'),
  )
  return updated.length > 0
}

export type FeedItem = {
  itemId: string
  label: string | null
  spaceId: string | null
  /** Who chose the space (`auto` = the sync's routing, `manual` = the user; null = nobody yet). */
  spaceSource: 'auto' | 'manual' | null
  /** The space its synced data is in (it stays there while paused); null = nothing synced. */
  dataSpaceId: string | null
  /** Names of the feed accounts synced from this connection (any space). */
  accounts: string[]
  /** Transactions stored for this connection (any space): what a move carries along. */
  transactionCount: number
  /** The connection's feed accounts in its space (paused: where its data is), with their mapping. */
  feedAccounts: FeedAccountView[]
  /** Health as the sync last read it from Pluggy (`connectionHealth`). */
  status: ConnectionStatus
}

/** A bank feed account as "Conexões" shows it. */
export type FeedAccountView = {
  id: string
  name: string
  /** `BANK` or `CREDIT`. */
  type: string
  subtype: string
  /** Last balance the bank reported (a card's open bill, positive = owed). */
  balanceCents: number
  /** Last 4 digits of the bank account / card ("••4821"). */
  numberHint: string | null
  /** The bank's branch; null for a card or when it does not say. */
  agency: string | null
  /** The name the user gave it here, used in Fluxi or not. */
  nickname: string | null
  accountId: string | null
  /** Who decided the mapping (`auto` / `manual`; null = nobody yet). */
  mappingSource: 'auto' | 'manual' | null
  /** Ledger entries materialized from it (what an unmap/remap deletes). */
  entryCount: number
  /** Bank transactions stored for it (zero with a zero balance = "sem movimento"). */
  transactionCount: number
  /** Date (`YYYY-MM-DD`) of its latest stored transaction; null = none in the synced window. */
  lastMovement: string | null
  /** A card's status from Pluggy; null for bank accounts or when unknown. */
  cardStatus: CardStatus | null
  /** Holder kind (`person`/`company`); null when unknown. */
  holderType: HolderType | null
}

/** Byte order, like the `C` collation the database sorted these with. */
function compareText(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

/** The user's bank connections with the accounts and transactions stored for each. */
export async function listFeedItems(userId: string): Promise<FeedItem[]> {
  const client = await db(userId)
  const [items, feeds, stats] = await Promise.all([
    client
      .from('bank_feed_items')
      .select('*')
      .eq('user_id', userId)
      // Another connection carries it on.
      .is('replaced_by', null)
      .order('created_at')
      .order('item_id'),
    client
      .from('bank_feed_accounts')
      .select(
        'id, item_id, space_id, name, type, subtype, balance_cents, number_hint, agency, nickname, account_id, mapping_source, card_status, holder_type',
      )
      .eq('user_id', userId),
    client
      .from('feed_account_stats')
      .select('feed_account_id, transaction_count, last_movement, entry_count')
      .eq('user_id', userId),
  ])
  const statsOf = new Map(rows(stats).map((s) => [s.feed_account_id, s]))
  const feedRows = rows(feeds)
    .map((f) => {
      const stat = statsOf.get(f.id)
      return {
        ...f,
        transactionCount: stat?.transaction_count ?? 0,
        entryCount: stat?.entry_count ?? 0,
        lastMovement: stat?.last_movement ?? null,
      }
    })
    .sort((a, b) => compareText(a.type, b.type) || compareText(a.name, b.name))
  return rows(items).map((item) => {
    const own = feedRows.filter((f) => f.item_id === item.item_id)
    // Paused: its data stays where it was, and so do its accounts.
    const home = item.space_id ?? own[0]?.space_id
    return {
      itemId: item.item_id,
      label: item.label,
      spaceId: item.space_id,
      spaceSource: mappingSourceOf(item.space_source),
      dataSpaceId: own[0]?.space_id ?? null,
      status: statusOfItem(item),
      accounts: [...new Set(own.map((f) => f.name))].sort(compareText),
      transactionCount: own.reduce((sum, f) => sum + f.transactionCount, 0),
      feedAccounts: own
        .filter((f) => f.space_id === home)
        .map((f) => ({
          id: f.id,
          name: f.name,
          type: f.type,
          subtype: f.subtype,
          balanceCents: f.balance_cents,
          numberHint: f.number_hint,
          agency: f.agency,
          nickname: f.nickname,
          accountId: f.account_id,
          mappingSource: mappingSourceOf(f.mapping_source),
          entryCount: f.entryCount,
          transactionCount: f.transactionCount,
          lastMovement: f.lastMovement,
          cardStatus: cardStatusOf(f.card_status),
          holderType: holderTypeFrom(f.holder_type),
        })),
    }
  })
}

function mappingSourceOf(value: string | null): FeedAccountView['mappingSource'] {
  return value === 'auto' || value === 'manual' ? value : null
}

function holderTypeFrom(value: string | null): HolderType | null {
  return HOLDER_TYPES.find((h) => h === value) ?? null
}

/**
 * Route one of the user's bank connections to one of the user's active spaces
 * (or unassign it with null) and, when it gets a space, move everything
 * already synced from it there, in one transaction (`assign_feed_item`). A
 * moved feed account loses its mapping (`account_id`): a fluxi account of the
 * old space cannot be referenced from the new one. When the destination
 * already holds the same external account (an earlier move back and forth),
 * the two are merged: the destination row is kept and only the transactions
 * it lacks (by external id) move. Unassigning keeps the stored data where it
 * is. Ledger entries never move: the ones materialized from the moved
 * transactions are deleted (the next sync materializes them in the new space
 * once its feed accounts are mapped). With a space, the space is materialized
 * right away: its feed accounts with movement are auto-linked and their
 * transactions become entries.
 */
export async function assignFeedItem(
  userId: string,
  itemId: string,
  spaceId: string | null,
  today: string,
): Promise<boolean> {
  const client = await db(userId)
  return rows(
    await client.rpc('assign_feed_item', {
      p_item_id: itemId,
      p_today: today,
      ...(spaceId === null ? {} : { p_space_id: spaceId }),
    }),
  )
}

export type ServerScope = Scope & { space: Space; spaces: Space[] }

/** The scope of `userId` for the space id it asked for (cookie or payload): `requested` is the untrusted space id. */
export async function resolveScope(
  userId: string,
  requested: string | undefined,
): Promise<ServerScope> {
  let spaces = await listSpaces(userId)
  let space = pickActiveSpace(spaces, requested)
  if (space === null) {
    await ensurePersonalSpace(userId)
    spaces = await listSpaces(userId)
    space = pickActiveSpace(spaces, requested)
    if (space === null) throw new Error('user has no personal space')
  }
  return { userId, spaceId: space.id, space, spaces }
}
