import 'server-only'

import { guarded, ok, type WriteResult } from '@/features/ledger/adapters/write-base'
import type { MergeInput } from '@/features/spaces/core/merge'
import { viewerDb } from '@/lib/db'

/**
 * "Juntar" (Configurações → Conexões): what the user kept by hand moves into
 * the account their bank feeds. The space is the bank account's own, not the
 * active one: the screen lists the connections of every space.
 */

/** What the merge does: entries that move, transfers between the two that go. Null = no such account. */
export async function previewMerge(
  userId: string,
  { fromId, intoId }: MergeInput,
): Promise<{ moved: number; dropped: number } | null> {
  const client = await viewerDb(userId)
  const spaceId = await spaceOf(userId, intoId)
  if (spaceId === null) return null
  const count = () =>
    client.from('entries').select('id', { count: 'exact', head: true }).eq('space_id', spaceId)
  const [all, between] = await Promise.all([
    count().or(`account_id.eq.${fromId},to_account_id.eq.${fromId}`),
    count().in('account_id', [fromId, intoId]).in('to_account_id', [fromId, intoId]),
  ])
  if (all.error) throw all.error
  if (between.error) throw between.error
  const dropped = between.count ?? 0
  return { moved: (all.count ?? 0) - dropped, dropped }
}

/** Moves the entries and deletes the hand-made account (`merge_accounts`). There is no undo. */
export async function mergeAccounts(
  userId: string,
  { fromId, intoId }: MergeInput,
): Promise<WriteResult> {
  const spaceId = await spaceOf(userId, intoId)
  if (spaceId === null) return { ok: false, reason: 'not_found' }
  return guarded(async () => {
    const { error } = await (
      await viewerDb(userId)
    ).rpc('merge_accounts', { p_space_id: spaceId, p_from_id: fromId, p_into_id: intoId })
    if (error) throw error
    return ok
  })
}

async function spaceOf(userId: string, accountId: string): Promise<string | null> {
  const { data, error } = await (
    await viewerDb(userId)
  )
    .from('accounts')
    .select('space_id')
    .eq('user_id', userId)
    .eq('id', accountId)
    .maybeSingle()
  if (error) throw error
  return data?.space_id ?? null
}
