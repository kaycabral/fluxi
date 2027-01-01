import 'server-only'

import { rows, type FluxiClient, type Json } from '@/db'
import {
  aliasesOf,
  feedAccountShortLabel,
  institutionOf,
  normalizeName,
} from '@/features/bank-feed/core/institution'
import { createdTypeFor } from '@/features/bank-feed/core/mapping'
import { viewerDb } from '@/lib/db'
import { randomUUID } from 'node:crypto'

/**
 * "Usar no Fluxi" of a bank feed account that feeds none (Configurações →
 * Conexões): gives it an account of its own. The names of the account and its
 * bank are resolved here (institution rules in `core/institution.ts`);
 * `map_feed_account` then, in one transaction, checks the feed account is the
 * user's and its connection is routed to its space, creates the account and
 * materializes the space. What the user kept by hand comes into it with
 * "Juntar" (`merge.write.ts`), never by feeding the hand-made account.
 */

export type LinkResult = { ok: true } | { ok: false; reason: 'not_found' }

type Feed = {
  id: string
  spaceId: string
  itemId: string
  type: string
  subtype: string
  name: string
}

/**
 * The account to create: named after the feed's, in the space's bank named like
 * the connection's institution (created when there is none).
 */
async function newAccountFor(client: FluxiClient, feed: Feed): Promise<Json> {
  const [siblings, spaceBanks] = await Promise.all([
    client
      .from('bank_feed_accounts')
      .select('id, name, type, holder_type')
      .eq('space_id', feed.spaceId)
      .eq('item_id', feed.itemId),
    client
      .from('banks')
      .select('id, name, sort, created_at')
      .eq('space_id', feed.spaceId)
      .is('archived_at', null)
      .order('sort')
      .order('created_at')
      .order('id'),
  ])
  const ordered = rows(siblings).sort(
    (a, b) => compareText(a.type, b.type) || compareText(a.name, b.name) || compareText(a.id, b.id),
  )
  const institution = institutionOf(
    ordered.map((s) => s.name),
    ordered.map((s) => s.holder_type),
  )
  const aliases = aliasesOf(institution)
  const existing = rows(spaceBanks).find((b) => aliases.includes(normalizeName(b.name.trim())))
  return {
    kind: 'create',
    account_id: randomUUID(),
    account_name: feedAccountShortLabel(institution, feed).slice(0, 80),
    account_type: createdTypeFor(feed.type),
    bank_id: existing?.id ?? randomUUID(),
    bank_name: existing === undefined ? institution.slice(0, 80) : null,
  }
}

/** Byte order, like the `C` collation the database sorted these with. */
function compareText(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

export async function linkFeedAccount(
  userId: string,
  feedAccountId: string,
  today: string,
): Promise<LinkResult> {
  const client = await viewerDb(userId)
  const { data: feed, error } = await client
    .from('bank_feed_accounts')
    .select('id, space_id, item_id, type, subtype, name, account_id')
    .eq('id', feedAccountId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  // Routing (the connection is in the feed account's space) is checked by the RPC.
  if (feed === null) return { ok: false, reason: 'not_found' }
  // Already feeding an account (the sync got there first): it stays as it is.
  if (feed.account_id !== null) return { ok: true }
  const target = await newAccountFor(client, {
    id: feed.id,
    spaceId: feed.space_id,
    itemId: feed.item_id,
    type: feed.type,
    subtype: feed.subtype,
    name: feed.name,
  })
  const outcome = rows(
    await client.rpc('map_feed_account', {
      p_feed_account_id: feed.id,
      p_target: target,
      p_today: today,
    }),
  )
  return outcome === 'ok' ? { ok: true } : { ok: false, reason: 'not_found' }
}

/**
 * Names a bank feed account, used in Fluxi or not. The account it comes to feed
 * takes the name (trigger `name_account_after_feed`).
 */
export async function renameFeedAccount(
  userId: string,
  input: { feedAccountId: string; name: string },
): Promise<LinkResult> {
  const { data, error } = await (
    await viewerDb(userId)
  )
    .from('bank_feed_accounts')
    .update({ nickname: input.name })
    .eq('id', input.feedAccountId)
    .eq('user_id', userId)
    .select('id')
  if (error) throw error
  return data.length === 0 ? { ok: false, reason: 'not_found' } : { ok: true }
}
