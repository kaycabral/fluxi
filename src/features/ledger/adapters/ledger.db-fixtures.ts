import { rows, type Tables } from '@/db'
import { adminDb, signUp, type TestUser } from '@/db/test-clients'
import type { EntryFields } from '@/features/ledger/core/schemas'
import type { Scope } from '@/features/spaces/core/space'
import { randomUUID } from 'node:crypto'
import { createAccount, createBank } from './ledger.write'

/**
 * Fixtures of the ledger's Data API suites (`*.db.test.ts`): signed-up users
 * with a bank and accounts, and the rows as stored, read with the secret key
 * so an assertion never depends on the RLS under test.
 */

export type LedgerUser = TestUser & {
  bankId: string
  accountId: string
  otherAccountId: string
}

/** A new user with the bank "BTG", a checking account and an investment one. */
export async function ledgerUser(name: string, openingBalanceCents = 100000): Promise<LedgerUser> {
  const user = await signUp(name)
  const bankId = randomUUID()
  const accountId = randomUUID()
  const otherAccountId = randomUUID()
  await createBank(user.scope, { id: bankId, name: 'BTG' })
  await createAccount(user.scope, {
    id: accountId,
    bankId,
    name: 'Conta',
    type: 'checking',
    openingBalanceCents,
  })
  await createAccount(user.scope, {
    id: otherAccountId,
    bankId,
    name: 'Reserva',
    type: 'investment',
    openingBalanceCents: 0,
  })
  return { ...user, bankId, accountId, otherAccountId }
}

/** A monthly rent of R$ 2.000 on day 10 from Dec/2026, with `patch`. */
export function expense(accountId: string, patch: Partial<EntryFields> = {}): EntryFields {
  return {
    kind: 'expense',
    description: 'Aluguel',
    amountCents: -200000,
    accountId,
    toAccountId: null,
    categoryId: null,
    budgetGroup: 'essential',
    tags: ['casa'],
    startMonth: '2026-12',
    day: 10,
    recurrence: 'monthly',
    repeatEvery: 1,
    monthBy: 'day',
    installments: null,
    endMonth: null,
    parts: [],
    ...patch,
  }
}

/** The space's entries as stored, by start month (then creation). */
export async function entryRows(scope: Scope): Promise<Tables<'entries'>[]> {
  return rows(
    await adminDb()
      .from('entries')
      .select('*')
      .eq('space_id', scope.spaceId)
      .order('start_month')
      .order('created_at')
      .order('id'),
  )
}

export async function partRows(entryId: string): Promise<Tables<'entry_parts'>[]> {
  return rows(await adminDb().from('entry_parts').select('*').eq('entry_id', entryId).order('sort'))
}

export async function overrideRows(entryId: string): Promise<Tables<'entry_overrides'>[]> {
  return rows(
    await adminDb().from('entry_overrides').select('*').eq('entry_id', entryId).order('month'),
  )
}

/** Payments of `users`, by month, paid date, part position, then entry. */
export async function paymentRows(...users: string[]): Promise<Tables<'occurrence_payments'>[]> {
  const [payments, parts] = await Promise.all([
    adminDb().from('occurrence_payments').select('*').in('user_id', users),
    adminDb().from('entry_parts').select('id, sort').in('user_id', users),
  ])
  const sortOf = new Map(rows(parts).map((p) => [p.id, p.sort]))
  const position = (p: Tables<'occurrence_payments'>) =>
    p.part_id === null ? -1 : (sortOf.get(p.part_id) ?? -1)
  return rows(payments).sort(
    (a, b) =>
      a.month.localeCompare(b.month) ||
      a.paid_on.localeCompare(b.paid_on) ||
      position(a) - position(b) ||
      a.entry_id.localeCompare(b.entry_id),
  )
}

/** The Postgres error a Data API call failed with. */
export async function rejection(
  call: PromiseLike<{ error: { code: string; message: string } | null }>,
): Promise<{ code: string; message: string }> {
  const { error } = await call
  if (error === null) throw new Error('expected the statement to fail')
  return { code: error.code, message: error.message }
}
