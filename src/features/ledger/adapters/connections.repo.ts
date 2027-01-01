import 'server-only'

import { rows, type Tables } from '@/db'
import {
  connectionStatusOf,
  isEnded,
  type ConnectionStatus,
} from '@/features/bank-feed/core/health'
import { connectionInstitution } from '@/features/bank-feed/core/institution'
import { viewerDb } from '@/lib/db'
import type { Scope } from './scope-filter'

/** The bank connections of a space, as the dashboard shows them. */

const dateOrNull = (value: string | null) => (value === null ? null : new Date(value))

/**
 * Institutions of the space's bank connections that have no feed account
 * linked to a fluxi account (none synced yet, or none with movement): the
 * dashboard shows them at R$ 0,00 so a connection never looks missing. A
 * connection without feed accounts falls back to its label. Named like
 * Configurações → Conexões (`connectionInstitution`), never "MeuPluggy".
 */
export async function listUnlinkedConnectedInstitutions(scope: Scope): Promise<string[]> {
  const client = await viewerDb(scope.userId)
  const [items, feeds] = await Promise.all([
    client
      .from('bank_feed_items')
      .select('*')
      .eq('space_id', scope.spaceId)
      .is('replaced_by', null),
    client
      .from('bank_feed_accounts')
      .select('item_id, name, holder_type, account_id')
      .eq('space_id', scope.spaceId),
  ])
  const names = rows(items)
    .filter((item) => !isEnded(statusOfItem(item)))
    .map((item) => {
      const own = rows(feeds).filter((f) => f.item_id === item.item_id)
      if (own.some((f) => f.account_id !== null)) return null
      return connectionInstitution(
        own.map((f) => f.name),
        item.label,
        own.map((f) => f.holder_type),
      )
    })
    .filter((name): name is string => name !== null)
  return [...new Set(names)].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

/** The stored health of a connection. */
export function statusOfItem(item: Tables<'bank_feed_items'>): ConnectionStatus {
  return connectionStatusOf({
    itemStatus: item.item_status,
    executionStatus: item.execution_status,
    errorCode: item.error_code,
    lastUpdatedAt: dateOrNull(item.last_updated_at),
    nextSyncAt: dateOrNull(item.next_sync_at),
    consentExpiresAt: dateOrNull(item.consent_expires_at),
    consentUntil: dateOrNull(item.consent_until),
    institutionHealth: item.institution_health,
    checkedAt: dateOrNull(item.checked_at),
  })
}

/** A connection of the space: the fluxi banks it feeds, its institution name and its health. */
export type SpaceConnection = {
  /** Banks of the fluxi accounts its feed accounts are linked to (none = unlinked). */
  bankIds: string[]
  /** As Conexões names it (the dashboard keys unlinked ones by it). */
  institution: string | null
  status: ConnectionStatus
}

/** The space's bank connections with their health and the banks they feed ("Saldo hoje"). */
export async function listSpaceConnections(scope: Scope): Promise<SpaceConnection[]> {
  const client = await viewerDb(scope.userId)
  const [items, feeds, accounts] = await Promise.all([
    client
      .from('bank_feed_items')
      .select('*')
      .eq('space_id', scope.spaceId)
      .is('replaced_by', null),
    client
      .from('bank_feed_accounts')
      .select('item_id, name, holder_type, account_id')
      .eq('space_id', scope.spaceId),
    client.from('accounts').select('id, bank_id').eq('space_id', scope.spaceId),
  ])
  const bankOf = new Map(rows(accounts).map((a) => [a.id, a.bank_id]))
  return rows(items).map((item) => {
    const own = rows(feeds).filter((f) => f.item_id === item.item_id)
    const bankIds = own.flatMap((f) => {
      const bankId = f.account_id === null ? undefined : bankOf.get(f.account_id)
      return bankId === undefined ? [] : [bankId]
    })
    return {
      bankIds: [...new Set(bankIds)],
      institution: connectionInstitution(
        own.map((f) => f.name),
        item.label,
        own.map((f) => f.holder_type),
      ),
      status: statusOfItem(item),
    }
  })
}
