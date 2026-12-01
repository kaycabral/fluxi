import 'server-only'

import { rows, type FluxiClient, type Json } from '@/db'
import {
  aliasesOf,
  feedAccountShortLabel,
  institutionOf,
  normalizeName,
} from '@/features/bank-feed/core/institution'
import {
  compatibleTypes,
  createdTypeFor,
  type MapFeedAccountInput,
} from '@/features/bank-feed/core/mapping'
import { viewerDb } from '@/lib/db'
import { randomUUID } from 'node:crypto'

/**
 * "Conta no Fluxi" of a bank feed account (Configurações → Conexões). The
 * names of a new account and bank are resolved here (institution rules in
 * `core/institution.ts`); `map_feed_account` then, in one transaction, checks
 * the feed account is the user's and its connection is routed to its space,
 * checks or creates the target (an active account of that space of a
 * compatible type, a new one, or none), deletes what the feed account had
 * materialized when the mapping changes, saves the mapping and materializes
 * the space right away. The old account stops being anchored: its opening
 * balance stays as it was.
 */

export type MapFailure = 'not_found' | 'invalid_account'
export type MapResult = { ok: true } | { ok: false; reason: MapFailure }

type Feed = {
  id: string
  spaceId: string
  itemId: string
  type: string
  subtype: string
  name: string
}

/** The `p_target` of `map_feed_account` for the user's choice. */
async function targetOf(
  client: FluxiClient,
  feed: Feed,
  target: MapFeedAccountInput['target'],
): Promise<Json> {
  if (target.kind === 'none') return { kind: 'none' }
  if (target.kind === 'account') {
    return {
      kind: 'account',
      account_id: target.accountId,
      allowed_types: [...compatibleTypes(feed.type)],
    }
  }
  // "Criar conta": a bank named after the connection's institution (reused
  // when one of the space is named like it), the account after the feed's.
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

export async function mapFeedAccount(
  userId: string,
  input: MapFeedAccountInput,
  today: string,
): Promise<MapResult> {
  const client = await viewerDb(userId)
  const { data: feed, error } = await client
    .from('bank_feed_accounts')
    .select('id, space_id, item_id, type, subtype, name')
    .eq('id', input.feedAccountId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  // Routing (the connection is in the feed account's space) is checked by the RPC.
  if (feed === null) return { ok: false, reason: 'not_found' }
  const target = await targetOf(
    client,
    {
      id: feed.id,
      spaceId: feed.space_id,
      itemId: feed.item_id,
      type: feed.type,
      subtype: feed.subtype,
      name: feed.name,
    },
    input.target,
  )
  const outcome = rows(
    await client.rpc('map_feed_account', {
      p_feed_account_id: feed.id,
      p_target: target,
      p_today: today,
    }),
  )
  if (outcome === 'ok') return { ok: true }
  return { ok: false, reason: outcome === 'invalid_account' ? 'invalid_account' : 'not_found' }
}
