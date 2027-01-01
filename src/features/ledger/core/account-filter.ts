import type { Account, Bank, Entry } from './types'

/**
 * Account filter used by the timeline, the search and the calendar: empty for
 * every account, `b:<bankId>` for all accounts of a bank, or an account id.
 */
export type AccountFilter = string

const BANK_PREFIX = 'b:'

export function bankFilter(bankId: string): AccountFilter {
  return `${BANK_PREFIX}${bankId}`
}

export function bankIdOf(filter: AccountFilter): string | null {
  return filter.startsWith(BANK_PREFIX) ? filter.slice(BANK_PREFIX.length) : null
}

/** Accounts the filter covers; null means "all accounts" (no restriction). */
export function accountIdsOf(
  filter: AccountFilter,
  accounts: readonly (Pick<Account, 'id' | 'bankId'> & Partial<Pick<Account, 'archived'>>)[],
): string[] | null {
  if (filter === '') return null
  // Archived accounts count nowhere, not even when a filter names them.
  const live = accounts.filter((a) => a.archived !== true)
  const bankId = bankIdOf(filter)
  if (bankId !== null) return live.filter((a) => a.bankId === bankId).map((a) => a.id)
  return live.some((a) => a.id === filter) || !accounts.some((a) => a.id === filter) ? [filter] : []
}

/**
 * Accounts kept by the bank and account multi-selects (live ones only): of
 * the chosen banks (`[]` = any) and, among them, the chosen accounts (`[]` =
 * any); null when nothing is chosen (no restriction).
 */
export function accountIdsIn(
  filter: { banks: readonly string[]; accounts: readonly string[] },
  accounts: readonly (Pick<Account, 'id' | 'bankId'> & Partial<Pick<Account, 'archived'>>)[],
): string[] | null {
  if (filter.banks.length === 0 && filter.accounts.length === 0) return null
  return accounts
    .filter((a) => a.archived !== true)
    .filter((a) => filter.banks.length === 0 || filter.banks.includes(a.bankId))
    .filter((a) => filter.accounts.length === 0 || filter.accounts.includes(a.id))
    .map((a) => a.id)
}

/**
 * Accounts a balance view (day by day, calendar) sums: every account, a
 * bank's accounts or the one account chosen.
 */
export function decisionAccountIds(
  filter: AccountFilter,
  accounts: readonly (Pick<Account, 'id' | 'bankId'> & Partial<Pick<Account, 'archived'>>)[],
): string[] {
  return (
    accountIdsOf(filter, accounts) ?? accounts.filter((a) => a.archived !== true).map((a) => a.id)
  )
}

/** Whether an entry moves money in any account the filter covers. */
export function entryMatchesAccounts(
  entry: Pick<Entry, 'accountId' | 'toAccountId'>,
  ids: readonly string[] | null,
): boolean {
  if (ids === null) return true
  return (
    ids.includes(entry.accountId) || (entry.toAccountId !== null && ids.includes(entry.toAccountId))
  )
}

/** `Banco · Conta`, or `–` for an unknown id. */
export function accountLabel(
  accountId: string | null,
  accounts: readonly Pick<Account, 'id' | 'bankId' | 'name'>[],
  banks: readonly Pick<Bank, 'id' | 'name'>[],
): string {
  const account = accounts.find((a) => a.id === accountId)
  if (account === undefined) return '–'
  const bank = banks.find((b) => b.id === account.bankId)
  return bank === undefined ? account.name : `${bank.name} · ${account.name}`
}

/** The account's own name, for where its bank's logo already says the bank. */
export function accountName(
  accountId: string | null,
  accounts: readonly Pick<Account, 'id' | 'name'>[],
): string {
  return accounts.find((a) => a.id === accountId)?.name ?? '–'
}

/**
 * The account as a list row names it: the bank alone when it holds only this
 * account (`Nubank`), else `Banco · Conta`; `–` for an unknown id.
 */
export function shortAccountLabel(
  accountId: string | null,
  accounts: readonly Pick<Account, 'id' | 'bankId' | 'name'>[],
  banks: readonly Pick<Bank, 'id' | 'name'>[],
): string {
  const account = accounts.find((a) => a.id === accountId)
  if (account === undefined) return '–'
  const bank = banks.find((b) => b.id === account.bankId)
  if (bank === undefined) return account.name
  const siblings = accounts.filter((a) => a.bankId === account.bankId).length
  return siblings === 1 ? bank.name : `${bank.name} · ${account.name}`
}

/** Human label of a filter (`Nubank (todas)`, `BTG · Conta`, `Todas as contas`). */
export function filterLabel(
  filter: AccountFilter,
  accounts: readonly Pick<Account, 'id' | 'bankId' | 'name'>[],
  banks: readonly Pick<Bank, 'id' | 'name'>[],
): string {
  if (filter === '') return 'Todas as contas'
  const bankId = bankIdOf(filter)
  if (bankId !== null) return banks.find((b) => b.id === bankId)?.name ?? '–'
  return accountLabel(filter, accounts, banks)
}
