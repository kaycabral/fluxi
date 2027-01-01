// The forecasts of a connected account against the LOCAL stack: what
// `ledger_forecasts` reads, and the ledger the pages get from it.
import { rows } from '@/db'
import { adminDb, anonDb, signUp } from '@/db/test-clients'
import { projectWindow } from '@/features/ledger/core/view'
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadForecastMarks } from './ledger-window.repo'
import { ledgerUser, rejection, type LedgerUser } from './ledger.db-fixtures'
import { loadLedgerSince } from './views'

const TODAY = '2026-12-15'
const PLANNED = '2026-11-24T12:00:00Z'

describe('ledger_forecasts', () => {
  let user: LedgerUser
  const ids = { light: randomUUID(), water: randomUUID(), late: randomUUID(), real: randomUUID() }

  beforeAll(async () => {
    user = await ledgerUser('forecasts')
    const db = adminDb()
    const own = { user_id: user.scope.userId, space_id: user.scope.spaceId }
    const [feed, item, tx] = [randomUUID(), randomUUID(), [randomUUID(), randomUUID()] as const]
    const seen = '2026-12-15T15:00:00Z'
    rows(
      await db
        .from('bank_feed_items')
        .insert({ user_id: own.user_id, item_id: item, last_updated_at: seen })
        .select('item_id'),
    )
    rows(
      await db
        .from('bank_feed_accounts')
        .insert({
          id: feed,
          ...own,
          source: 'pluggy',
          external_id: randomUUID(),
          item_id: item,
          institution: 'BTG',
          name: 'Conta',
          type: 'BANK',
          subtype: 'CHECKING_ACCOUNT',
          balance_cents: 0,
          account_id: user.accountId,
          mapping_source: 'manual',
          synced_at: '2026-12-15T23:00:00Z',
        })
        .select('id'),
    )
    rows(
      await db
        .from('bank_transactions')
        .insert(
          [
            { id: tx[0], date: '2026-01-05', amount_cents: -100, description: 'Primeira' },
            { id: tx[1], date: '2026-12-12', amount_cents: -19240, description: 'PAG LUZ SA' },
          ].map((t) => ({
            ...own,
            ...t,
            feed_account_id: feed,
            external_id: t.id,
            status: 'POSTED',
            synced_at: seen,
          })),
        )
        .select('id'),
    )
    const entry = (id: string, description: string, day: number, created_at: string) => ({
      ...own,
      id,
      kind: 'expense' as const,
      description,
      amount_cents: -20000,
      account_id: user.accountId,
      start_month: '2026-12-01',
      day,
      recurrence: 'monthly' as const,
      created_at,
    })
    rows(
      await db
        .from('entries')
        .insert([
          entry(ids.light, 'Luz', 14, PLANNED),
          entry(ids.water, 'Água', 13, PLANNED),
          // Entered after it happened: a record.
          entry(ids.late, 'Feira', 2, '2026-12-10T12:00:00Z'),
          { ...entry(ids.real, 'PAG LUZ SA', 12, seen), recurrence: 'none', amount_cents: -19240 },
        ])
        .select('id'),
    )
    rows(
      await db
        .from('bank_entry_links')
        .insert({ ...own, bank_transaction_id: tx[1], entry_id: ids.real })
        .select('entry_id'),
    )
  })

  it('tells what the bank already has from what it still owes', async () => {
    expect(await loadForecastMarks(user.scope, TODAY)).toEqual({
      gone: [`${ids.light}|2026-12`],
      waiting: [{ entryId: ids.water, competence: '2026-12', month: '2026-12' }],
    })
  })

  it('hands the pages a month without the copy', async () => {
    const ledger = await loadLedgerSince(user.scope, '2026-12', TODAY)
    if (!ledger.ok) throw new Error('ledger unavailable')
    const [december, january] = projectWindow(ledger.data, '2026-12', '2027-01')
    expect(december?.counted.map((l) => [l.entry.id, l.day])).toEqual([
      [ids.late, 2],
      [ids.real, 12],
      [ids.water, 15],
    ])
    expect(january?.landings).toHaveLength(3)
  })

  it('shows nothing of another user, and nothing at all signed out', async () => {
    const stranger = await signUp('forecasts-stranger')
    const spied = { ...stranger.scope, spaceId: user.scope.spaceId }
    expect(await loadForecastMarks(spied, TODAY)).toEqual({ gone: [], waiting: [] })
    const args = { p_space_id: user.scope.spaceId, p_today: TODAY }
    expect((await rejection(anonDb().rpc('ledger_forecasts', args))).code).toBe('42501')
  })
})
