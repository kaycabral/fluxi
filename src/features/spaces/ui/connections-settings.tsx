'use client'

import { isEnded, NEVER_CHECKED } from '@/features/bank-feed/core/health'
import { OpenFinanceIcon } from '@/features/bank-feed/ui/open-finance-icon'
import { renameAccountAction } from '@/features/ledger/adapters/actions/accounts'
import type { ActionResult } from '@/features/ledger/core/action-result'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import type { Bank } from '@/features/ledger/core/types'
import {
  ArchiveAccountDialog,
  DeleteAccountDialog,
  RenameAccountDialog,
} from '@/features/ledger/ui/account-dialogs'
import { useAction } from '@/features/ledger/ui/budget/shared'
import { NewAccountDialog } from '@/features/ledger/ui/new-account-dialog'
import {
  assignFeedItemAction,
  linkFeedAccountAction,
  renameFeedAccountAction,
} from '@/features/spaces/adapters/actions/spaces'
import type { PluggyAccessState } from '@/features/spaces/core/pluggy-access'
import { switcherSpaces, type Space } from '@/features/spaces/core/space'
import { ArchivedAccounts } from '@/features/spaces/ui/archived-accounts'
import {
  agencyFact,
  ConnectionCard,
  connectionName,
  ManualBankCard,
  MoveDialog,
  type AccountActions,
  type BankConnection,
  type FeedAccount,
  type PendingMove,
} from '@/features/spaces/ui/bank-connections'
import {
  AddAccountAction,
  AddAccountButton,
  type ConnectBank,
} from '@/features/spaces/ui/connect-bank'
import { EndedConnections } from '@/features/spaces/ui/ended-connections'
import { MergeAccountDialog } from '@/features/spaces/ui/merge-account-dialog'
import { OwnBankDialog, PluggyKeySettings } from '@/features/spaces/ui/pluggy-access'
import { Button, SettingsEmpty, SettingsGroup } from '@cbrl/design'
import { useState } from 'react'

/** The dialog an account's "…" (or the "+") opened. */
type Open =
  | { kind: 'new' }
  | { kind: 'bank'; withKey: boolean }
  | { kind: 'archive' | 'remove' | 'merge'; account: ManagedAccount }
  | { kind: 'rename'; name: string; rename: (name: string) => Promise<ActionResult> }
  | { kind: 'move'; move: PendingMove }

/**
 * Where each account of the space shows, so that none is missing: under the
 * connection that feeds it, or the one of its bank when kept by hand; the rest
 * by bank. A connection the user ended keeps its card while it has accounts in
 * use, else it is folded away.
 */
function arrange(
  connections: readonly BankConnection[],
  accounts: readonly ManagedAccount[],
  banks: readonly Bank[],
) {
  const active = accounts.filter((a) => !a.archived)
  const named = connections.map((connection, index) => {
    const fed = active.filter((a) => connection.feedAccounts.some((f) => f.accountId === a.id))
    return { connection, name: connectionName(connection, index), fed }
  })
  const over = (c: (typeof named)[number]) =>
    isEnded(c.connection.status ?? NEVER_CHECKED) && c.fed.length === 0
  const loose = active.filter((a) => !named.some((c) => c.fed.includes(a)))
  const open = named.filter((c) => !over(c))
  // Its own bank first; the user may also have one by hand with the bank's name.
  const homeOf = (bank: Pick<Bank, 'id' | 'name'>) =>
    open.find((c) => c.fed.some((a) => a.bankId === bank.id)) ??
    open.find((c) => c.name === bank.name)
  return {
    cards: open.map((c) => ({
      ...c,
      manual: loose.filter((a) => homeOf({ id: a.bankId, name: a.bankName }) === c),
    })),
    byHand: banks
      .filter((b) => homeOf(b) === undefined)
      .map((bank) => ({ bank, accounts: loose.filter((a) => a.bankId === bank.id) }))
      .filter((b) => b.accounts.length > 0),
    ended: named.filter(over).map(({ connection, name }) => ({ itemId: connection.itemId, name })),
  }
}

/**
 * Configurações → Conexões e contas: every bank of the current space, the
 * connected ones first, each with its accounts ({@link arrange}). "+" connects
 * a bank or adds an account kept by hand; the "…" of an account renames,
 * archives or brings one kept by hand into it, for good. Moving a connection
 * to another space takes everything synced from it along, so it asks first;
 * "Sem espaço" pauses it and keeps the data where it is.
 */
export function ConnectionsSettings({
  connections,
  spaces,
  banks,
  accounts,
  access = 'app',
  connectBank: connectWindow = null,
  onChanged,
}: {
  connections: readonly BankConnection[]
  spaces: readonly Space[]
  banks: readonly Bank[]
  /** The accounts of the current space, archived ones included. */
  accounts: readonly ManagedAccount[]
  /** With which Pluggy access the banks are read: with one of their own, the user connects by its codes. */
  access?: PluggyAccessState
  /** Opens Pluggy's window, for who uses the app's access; null where it is not offered. */
  connectBank?: ConnectBank | null
  /** After a successful change (the settings modal reloads its data). */
  onChanged?: () => void
}) {
  const [pending, run] = useAction()
  const [open, setOpen] = useState<Open | null>(null)
  const close = () => setOpen(null)
  const done = () => {
    close()
    onChanged?.()
  }
  const connectBank: ConnectBank | null =
    access === 'app'
      ? connectWindow
      : { connect: () => setOpen({ kind: 'bank', withKey: access !== 'active' }), busy: false }
  const { cards, byHand, ended } = arrange(connections, accounts, banks)
  const manual = accounts.filter((a) => !a.connected)
  const on: AccountActions = {
    rename: ({ id, name }) =>
      setOpen({ kind: 'rename', name, rename: (next) => renameAccountAction({ id, name: next }) }),
    archive: (account) => setOpen({ kind: 'archive', account }),
    remove: (account) => setOpen({ kind: 'remove', account }),
    merge: manual.length > 0 ? (account) => setOpen({ kind: 'merge', account }) : null,
  }
  const link = (feed: FeedAccount) =>
    run(() => linkFeedAccountAction({ feedAccountId: feed.id }), 'Conta criada.', onChanged)
  const renameFeed = (feed: FeedAccount, name: string) =>
    setOpen({
      kind: 'rename',
      name,
      rename: (next) => renameFeedAccountAction({ feedAccountId: feed.id, name: next }),
    })
  const agencyOf = (account: ManagedAccount) =>
    connections
      .flatMap((c) =>
        c.feedAccounts
          .filter((f) => f.accountId === account.id)
          .map((f) => agencyFact(f, c.feedAccounts)),
      )
      .find((fact) => fact !== null) ?? null
  const options = switcherSpaces(spaces)
  const assign = (itemId: string, space: Space | null) =>
    run(
      () => assignFeedItemAction({ itemId, spaceId: space?.id ?? null }),
      space === null ? 'Conexão pausada.' : `Conexão em ${space.name}.`,
      done,
    )
  const choose = ({ connection, name, manual }: (typeof cards)[number], value: string) => {
    const space = options.find((s) => s.id === value)
    // "Sem espaço" matches no space: pause, keeping the data.
    if (space === undefined) return assign(connection.itemId, null)
    const hasData = connection.accounts.length > 0 || connection.transactionCount > 0
    if (!hasData) return assign(connection.itemId, space)
    setOpen({ kind: 'move', move: { connection, name, space, staying: manual.length } })
  }
  const add = { connectBank, onNewAccount: () => setOpen({ kind: 'new' }) }
  const empty = cards.length === 0 && byHand.length === 0

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <AddAccountAction {...add} />
      {/* Phones: the app bar already has the title and the action. */}
      <SettingsGroup
        title="Bancos"
        action={<AddAccountButton {...add} />}
        className="max-md:hidden"
      />
      {empty ? (
        <SettingsGroup>
          <SettingsEmpty>
            {connectBank === null
              ? 'Nenhuma conta neste espaço. Crie a primeira para começar a lançar transações.'
              : 'Nenhuma conta neste espaço. Conecte um banco ou crie uma conta manual.'}
          </SettingsEmpty>
          {connectBank !== null && (
            <Button
              type="button"
              className="my-2 w-fit"
              pending={connectBank.busy}
              onClick={connectBank.connect}
            >
              <OpenFinanceIcon /> Conectar banco
            </Button>
          )}
        </SettingsGroup>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-6" aria-label="Bancos">
          {cards.map((card) => (
            <li key={card.connection.itemId}>
              <ConnectionCard
                connection={card.connection}
                name={card.name}
                spaces={options}
                accounts={accounts}
                manual={card.manual}
                disabled={pending}
                connectBank={connectBank}
                on={on}
                onChooseSpace={(value) => choose(card, value)}
                onLink={link}
                onRename={renameFeed}
              />
            </li>
          ))}
          {byHand.map(({ bank, accounts }) => (
            <li key={bank.id}>
              <ManualBankCard name={bank.name} accounts={accounts} disabled={pending} on={on} />
            </li>
          ))}
        </ul>
      )}
      <EndedConnections connections={ended} connectBank={connectBank} />
      <ArchivedAccounts
        accounts={accounts.filter((a) => a.archived)}
        agencyOf={agencyOf}
        onChanged={onChanged}
      />
      <PluggyKeySettings
        state={access}
        onReplace={() => setOpen({ kind: 'bank', withKey: true })}
        onChanged={onChanged}
      />

      {/* Mounted on open, so each one starts blank. */}
      {open?.kind === 'new' && <NewAccountDialog banks={banks} onClose={close} onCreated={done} />}
      {open?.kind === 'bank' && (
        <OwnBankDialog
          withKey={open.withKey}
          onClose={close}
          onConnected={done}
          onArrived={() => onChanged?.()}
        />
      )}
      {open?.kind === 'rename' && (
        <RenameAccountDialog name={open.name} rename={open.rename} onClose={close} onDone={done} />
      )}
      {open?.kind === 'archive' && (
        <ArchiveAccountDialog account={open.account} onClose={close} onDone={done} />
      )}
      {open?.kind === 'remove' && (
        <DeleteAccountDialog account={open.account} onClose={close} onDone={done} />
      )}
      {open?.kind === 'merge' && (
        <MergeAccountDialog
          into={open.account}
          candidates={manual}
          onClose={close}
          onMerged={done}
        />
      )}
      {open?.kind === 'move' && (
        <MoveDialog
          move={open.move}
          busy={pending}
          onCancel={close}
          onConfirm={() => assign(open.move.connection.itemId, open.move.space)}
        />
      )}
    </div>
  )
}
