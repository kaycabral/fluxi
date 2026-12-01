import { rows } from '@/db'
import { adminClient } from './seed'

/**
 * Removes what a bank feed spec wrote for the worker's E2E user `userId`: the
 * entries materialized from its feed (and their links), rules, feed accounts,
 * connections, and the banks named `bankNames` with their accounts and
 * entries. Never touches another user.
 */
export async function cleanBankFeed(userId: string, bankNames: readonly string[]): Promise<void> {
  const db = adminClient()
  const linked = rows(
    await db.from('bank_entry_links').delete().eq('user_id', userId).select('entry_id'),
  )
  const ids = linked.flatMap((l) => (l.entry_id === null ? [] : [l.entry_id]))
  if (ids.length > 0) {
    rows(await db.from('entries').delete().eq('user_id', userId).in('id', ids).select('id'))
  }
  rows(await db.from('categorization_rules').delete().eq('user_id', userId).select('id'))
  rows(await db.from('bank_feed_accounts').delete().eq('user_id', userId).select('id'))
  rows(await db.from('bank_feed_items').delete().eq('user_id', userId).select('item_id'))
  const banks = rows(
    await db
      .from('banks')
      .select('id')
      .eq('user_id', userId)
      .in('name', [...bankNames]),
  )
  const bankIds = banks.map((b) => b.id)
  if (bankIds.length === 0) return
  const accounts = rows(
    await db.from('accounts').select('id').eq('user_id', userId).in('bank_id', bankIds),
  )
  const accountIds = accounts.map((a) => a.id)
  if (accountIds.length > 0) {
    rows(
      await db
        .from('entries')
        .delete()
        .eq('user_id', userId)
        .in('account_id', accountIds)
        .select('id'),
    )
  }
  rows(await db.from('accounts').delete().eq('user_id', userId).in('bank_id', bankIds).select('id'))
  rows(await db.from('banks').delete().eq('user_id', userId).in('id', bankIds).select('id'))
}
