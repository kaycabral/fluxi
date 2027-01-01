import 'server-only'

import { rows } from '@/db'
import {
  listAccounts,
  listBanks,
  listConnectedAccountIds,
  listConnectedNumberHints,
} from '@/features/ledger/adapters/ledger.repo'
import { projectLedger } from '@/features/ledger/adapters/projection'
import { accountBalancesOn } from '@/features/ledger/core/dashboard'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import type { Bank } from '@/features/ledger/core/types'
import type { Scope } from '@/features/spaces/core/space'
import { viewerDb } from '@/lib/db'

/** The banks and accounts of a space, archived ones included, with the balances of `today`. */
export async function loadManagedAccounts(
  scope: Scope,
  today: string,
): Promise<{ banks: Bank[]; accounts: ManagedAccount[] }> {
  const month = today.slice(0, 7)
  const [banks, list, connected, hints, projection] = await Promise.all([
    listBanks(scope),
    listAccounts(scope),
    listConnectedAccountIds(scope),
    listConnectedNumberHints(scope),
    projectLedger(scope, { from: month, to: month }, today),
  ])
  const idle = await unusedAccounts(
    scope,
    list.filter((a) => a.archived || connected.includes(a.id)).map((a) => a.id),
  )
  const current = projection.months[0]
  const balances = current === undefined ? {} : accountBalancesOn(current, Number(today.slice(8)))
  return {
    banks,
    accounts: list.map((a) => ({
      id: a.id,
      bankId: a.bankId,
      bankName: banks.find((b) => b.id === a.bankId)?.name ?? 'Banco',
      name: a.name,
      type: a.type,
      archived: a.archived,
      balanceCents: a.archived ? 0 : (balances[a.id] ?? a.openingBalanceCents),
      connected: connected.includes(a.id),
      numberHints: hints[a.id] ?? [],
      deletable: idle.includes(a.id),
    })),
  }
}

/** Which of these accounts have no transaction, no goal and no money in the bank. */
async function unusedAccounts(scope: Scope, ids: readonly string[]): Promise<string[]> {
  const client = await viewerDb(scope.userId)
  const used = await Promise.all(
    ids.map(async (id) => {
      const [entries, goals, funded] = await Promise.all([
        client
          .from('entries')
          .select('id')
          .eq('space_id', scope.spaceId)
          .or(`account_id.eq.${id},to_account_id.eq.${id}`)
          .limit(1),
        client
          .from('goals')
          .select('id')
          .eq('space_id', scope.spaceId)
          .eq('account_id', id)
          .limit(1),
        client
          .from('bank_feed_accounts')
          .select('id')
          .eq('space_id', scope.spaceId)
          .eq('account_id', id)
          .neq('balance_cents', 0)
          .limit(1),
      ])
      return [entries, goals, funded].some((found) => rows(found).length > 0)
    }),
  )
  return ids.filter((_, i) => used[i] !== true)
}
