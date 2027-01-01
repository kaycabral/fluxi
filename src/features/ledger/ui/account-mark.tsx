import { BankLogo } from '@/features/bank-feed/ui/bank-logo'
import { accountName, shortAccountLabel } from '@/features/ledger/core/account-filter'
import type { Account, Bank, Entry } from '@/features/ledger/core/types'
import { ArrowRight } from 'lucide-react'

type Accounts = { accounts: readonly Account[]; banks: readonly Bank[] }

/** The bank an account is in, as its logo; the account by name for screen readers and on hover. */
export function AccountMark({
  accountId,
  data: { accounts, banks },
  size = 'row',
}: {
  accountId: string | null
  data: Accounts
  size?: 'row' | 'line'
}) {
  const bankId = accounts.find((a) => a.id === accountId)?.bankId
  const bank = banks.find((b) => b.id === bankId)
  if (bank === undefined) return null
  const label = shortAccountLabel(accountId, accounts, banks)
  return (
    <span title={label} className="inline-flex shrink-0">
      <BankLogo name={bank.name} label={label} size={size} />
    </span>
  )
}

/**
 * An account in a list: its bank's logo, never the bank's name beside it. The
 * account's own name only when the bank holds others.
 */
function AccountTag({
  accountId,
  data,
  named,
  size,
}: {
  accountId: string | null
  data: Accounts
  named: boolean
  size: 'row' | 'line'
}) {
  const account = data.accounts.find((a) => a.id === accountId)
  if (account === undefined) return null
  const alone = data.accounts.filter((a) => a.bankId === account.bankId).length === 1
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <AccountMark accountId={accountId} data={data} size={size} />
      {named && !alone && (
        <span aria-hidden className="truncate">
          {accountName(accountId, data.accounts)}
        </span>
      )}
    </span>
  )
}

/** The account of a transaction in a list; a transfer's two. */
export function EntryAccounts({
  entry,
  data,
  named = true,
  size = 'row',
}: {
  entry: Pick<Entry, 'kind' | 'accountId' | 'toAccountId'>
  data: Accounts
  /** False where the line is short: the logos alone. */
  named?: boolean
  /** `line` beside extra small text. */
  size?: 'row' | 'line'
}) {
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 align-middle">
      <AccountTag accountId={entry.accountId} data={data} named={named} size={size} />
      {entry.kind === 'transfer' && (
        <>
          <ArrowRight aria-label="para" className="size-3 shrink-0" />
          <AccountTag accountId={entry.toAccountId} data={data} named={named} size={size} />
        </>
      )}
    </span>
  )
}
