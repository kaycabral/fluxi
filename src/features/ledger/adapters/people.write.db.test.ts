// The name the user gives a CPF, on the LOCAL stack.
import { sql } from '@/db/local-sql'
import { signUp, type TestUser } from '@/db/test-clients'
import { beforeEach, describe, expect, it } from 'vitest'
import { loadEntryRows } from './ledger.repo'
import { namePerson } from './people.write'

const PERSON = `p:${'a'.repeat(64)}`
let ana: TestUser
let ids: string[]

/** A bank entry of the party `key`; returns its id. */
async function bankEntry(user: TestUser, key: string | null, n: number): Promise<string> {
  const { userId, spaceId } = user.scope
  const [row] = await sql<{ id: string }>`
    with b as (
      insert into banks (user_id, space_id, name) values (${userId}, ${spaceId}, ${`Banco ${n}`})
      returning id
    ), a as (
      insert into accounts (user_id, space_id, bank_id, name, type)
      select ${userId}, ${spaceId}, b.id, 'Conta', 'checking' from b returning id
    ), f as (
      insert into bank_feed_accounts (user_id, space_id, source, external_id, item_id, institution,
        name, type, subtype, balance_cents, synced_at, account_id, mapping_source)
      select ${userId}, ${spaceId}, 'pluggy', ${`acc-${n}`}, 'item-1', 'Banco', 'Conta', 'BANK',
        'CHECKING_ACCOUNT', 0, now(), a.id, 'manual' from a returning id
    ), t as (
      insert into bank_transactions (user_id, space_id, feed_account_id, external_id, date,
        amount_cents, description, status, synced_at, party_key)
      select ${userId}, ${spaceId}, f.id, ${`tx-${n}`}, '2026-12-10', -5000, 'Pix enviado',
        'POSTED', now(), ${key} from f returning id
    ), e as (
      insert into entries (user_id, space_id, kind, description, amount_cents, account_id,
        start_month, day, recurrence)
      select ${userId}, ${spaceId}, 'expense', 'Pix enviado', -5000, a.id, '2026-12-01', 10, 'none' from a
      returning id
    )
    insert into bank_entry_links (user_id, space_id, bank_transaction_id, entry_id)
    select ${userId}, ${spaceId}, t.id, e.id from t, e returning entry_id as id`
  if (row === undefined) throw new Error('not created')
  return row.id
}

const names = async () => {
  const rows = await loadEntryRows(ana.db, ana.scope)
  return ids.map((id) => rows.find((r) => r.id === id)?.counterparty_name ?? null)
}

beforeEach(async () => {
  ana = await signUp('ana')
  ids = [
    await bankEntry(ana, PERSON, 1),
    await bankEntry(ana, PERSON, 2),
    await bankEntry(ana, null, 3),
  ]
})

describe('namePerson', () => {
  it('names every transaction with that person, renames, and goes back to the bank’s', async () => {
    const [entryId = '', , stranger = ''] = ids
    await expect(namePerson(ana.scope, { entryId, name: 'Maria' })).resolves.toEqual({ ok: true })
    await expect(names()).resolves.toEqual(['Maria', 'Maria', null])
    await namePerson(ana.scope, { entryId, name: 'Maria Silva' })
    await expect(names()).resolves.toEqual(['Maria Silva', 'Maria Silva', null])
    await namePerson(ana.scope, { entryId, name: '' })
    await expect(names()).resolves.toEqual([null, null, null])
    // The bank did not say who this one is.
    await expect(namePerson(ana.scope, { entryId: stranger, name: 'X' })).resolves.toEqual({
      ok: false,
      reason: 'invalid_reference',
    })
  })

  it('stays with its owner', async () => {
    const bia = await signUp('bia')
    const [entryId = ''] = ids
    await namePerson(ana.scope, { entryId, name: 'Maria' })
    await expect(namePerson(bia.scope, { entryId, name: 'Outra' })).resolves.toEqual({
      ok: false,
      reason: 'not_found',
    })
    const { data } = await bia.db.from('party_people').select('name')
    expect(data).toEqual([])
  })
})
