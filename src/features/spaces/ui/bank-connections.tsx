'use client'

import { useTimeZone } from '@/components/time-zone'
import type { CardStatus, HolderType } from '@/features/bank-feed/core/feed'
import {
  connectionHealth,
  isEnded,
  NEVER_CHECKED,
  type ConnectionStatus,
} from '@/features/bank-feed/core/health'
import { connectionInstitution, feedAccountShortLabel } from '@/features/bank-feed/core/institution'
import { ledgerBalanceOf } from '@/features/bank-feed/core/mapping'
import { cardTrouble } from '@/features/bank-feed/core/status'
import { BankLogo } from '@/features/bank-feed/ui/bank-logo'
import { ConnectionHealthDot } from '@/features/bank-feed/ui/connection-health-dot'
import { ACCOUNT_TYPE_LABELS } from '@/features/ledger/core/labels'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import { withoutDigits } from '@/features/ledger/ui/account-label'
import type { Space } from '@/features/spaces/core/space'
import { AccountRow, type RowAction } from '@/features/spaces/ui/account-row'
import { ReconnectButton, type ConnectBank } from '@/features/spaces/ui/connect-bank'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsGroup,
  SettingsItem,
} from '@cbrl/design'
import { Archive, EyeOff, Merge, Pencil, Plus } from 'lucide-react'
import type * as React from 'react'
import { useState } from 'react'

/** A bank feed account under its connection (see `FeedAccountView`). */
export type FeedAccount = {
  id: string
  name: string
  type: string
  subtype: string
  balanceCents: number
  /** Last 4 digits of the bank account / card. */
  numberHint?: string | null
  /** The bank's branch. */
  agency?: string | null
  /** The name the user gave it here. */
  nickname?: string | null
  accountId: string | null
  /** Who decided the mapping (`auto` / `manual`; null = nobody yet). */
  mappingSource?: 'auto' | 'manual' | null
  entryCount: number
  /** Bank transactions stored for it (none and a zero balance = "sem movimento"). */
  transactionCount: number
  /** A card's status from Pluggy; null for bank accounts or when unknown. */
  cardStatus?: CardStatus | null
  /** Holder kind (`person`/`company`); null/absent when unknown. */
  holderType?: HolderType | null
}

/** A bank connection as the settings list shows it (see `listFeedItems`). */
export type BankConnection = {
  itemId: string
  label: string | null
  spaceId: string | null
  /** Who chose the space (`auto` = routed by the sync from the holder, `manual` = the user). */
  spaceSource?: 'auto' | 'manual' | null
  accounts: string[]
  transactionCount: number
  feedAccounts: FeedAccount[]
  /** Ids of the spaces it may be in (`destinationsOf`). */
  destinations: readonly string[]
  /** Health the sync last recorded; absent = never checked. */
  status?: ConnectionStatus
}

export const UNASSIGNED = 'none'

/** A move waiting for the user's confirmation. */
export type PendingMove = {
  connection: BankConnection
  name: string
  space: Space
  /** Accounts kept by hand in the bank: they stay. */
  staying: number
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Something happened on it (transactions or a balance): not noise. */
export function hasMovement(feed: Pick<FeedAccount, 'transactionCount' | 'balanceCents'>) {
  return feed.transactionCount > 0 || feed.balanceCents !== 0
}

/**
 * The name a connection shows: the institution derived from its accounts
 * (`institutionOf`, "… Empresas" when a company holds them), never the proxy
 * connector's "MeuPluggy". Without accounts in its space, the label the sync
 * derived the same way.
 */
export function connectionName(connection: BankConnection, index: number): string {
  const inSpace = connection.feedAccounts.length > 0
  const names = inSpace ? connection.feedAccounts.map((f) => f.name) : connection.accounts
  const holders = inSpace ? connection.feedAccounts.map((f) => f.holderType ?? null) : []
  return connectionInstitution(names, connection.label, holders) ?? `Conexão ${index + 1}`
}

/** What the "…" of an account does; `merge` is null with no account kept by hand to bring. */
export type AccountActions = {
  rename: (account: ManagedAccount) => void
  archive: (account: ManagedAccount) => void
  /** "Não usar no Fluxi", of a bank account without movement. */
  remove: (account: ManagedAccount) => void
  merge: ((into: ManagedAccount) => void) | null
}

/** The rows' actions of an account of Fluxi. */
function actionsOf(account: ManagedAccount, on: AccountActions): RowAction[] {
  const { merge } = on
  return [
    { label: 'Renomear', icon: <Pencil />, onSelect: () => on.rename(account) },
    ...(account.connected && merge !== null
      ? [{ label: 'Juntar', icon: <Merge />, onSelect: () => merge(account) }]
      : []),
    ...(account.connected && account.deletable
      ? [{ label: 'Não usar no Fluxi', icon: <EyeOff />, onSelect: () => on.remove(account) }]
      : []),
    { label: 'Arquivar', icon: <Archive />, onSelect: () => on.archive(account) },
  ]
}

/** An account's kind, unless its name already is it. */
function kindOf(account: ManagedAccount): string[] {
  const kind = ACCOUNT_TYPE_LABELS[account.type]
  return withoutDigits(account.name, account.numberHints) === kind ? [] : [kind]
}

/**
 * "Ag. 0020", only where it tells something: another account of the connection
 * ends with the same digits.
 */
export function agencyFact(feed: FeedAccount, siblings: readonly FeedAccount[]): string | null {
  if (!feed.agency || !feed.numberHint) return null
  const twin = siblings.some((s) => s.id !== feed.id && s.numberHint === feed.numberHint)
  return twin ? `Ag. ${feed.agency}` : null
}

/** The logo, the bank's name and, below it, `detail`. */
function BankTitle({
  name,
  detail,
  children,
}: {
  name: string
  detail: string
  children?: React.ReactNode
}) {
  return (
    <span className="text-foreground flex min-w-0 items-center gap-3 max-md:-ml-2">
      <BankLogo name={name} className="shrink-0" />
      <span className="grid min-w-0 gap-0.5">
        <span className="flex min-w-0 items-center gap-2 text-sm font-medium max-md:text-base">
          <span className="truncate">{name}</span>
          {children}
        </span>
        <span className="text-muted-foreground truncate text-sm font-normal">{detail}</span>
      </span>
    </span>
  )
}

const countOf = (n: number) => plural(n, 'conta', 'contas')

/** Accounts kept by hand in a bank with no connection: no status, no space to choose. */
export function ManualBankCard({
  name,
  accounts,
  disabled,
  on,
}: {
  name: string
  accounts: readonly ManagedAccount[]
  disabled: boolean
  on: AccountActions
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <SettingsGroup title={<BankTitle name={name} detail={countOf(accounts.length)} />} />
      <SettingsGroup listLabel={`Contas de ${name}`}>
        {accounts.map((account) => (
          <AccountRow
            key={account.id}
            name={account.name}
            bank={name}
            hints={account.numberHints}
            facts={kindOf(account)}
            balanceCents={account.balanceCents}
            actions={actionsOf(account, on)}
            disabled={disabled}
          />
        ))}
      </SettingsGroup>
    </div>
  )
}

/** Under the bank's name: how many accounts it shows, or why it shows none. */
function detailOf(c: BankConnection, shown: number): string {
  if (c.spaceId === null) return 'Não sincroniza'
  if (shown > 0) return countOf(shown)
  return c.feedAccounts.length > 0 ? 'Contas arquivadas' : 'Nenhuma conta ainda'
}

/**
 * A connection: header (institution, accounts, space) and its accounts, by the
 * name each one has in Fluxi ({@link feedAccountName}), with the ones kept by
 * hand in the same bank after them. Archived ones are in "Arquivadas";
 * the bank's without any movement are folded away.
 */
export function ConnectionCard({
  connection: c,
  name,
  spaces,
  accounts,
  manual,
  disabled,
  connectBank,
  on,
  onChooseSpace,
  onLink,
  onRename,
}: {
  connection: BankConnection
  name: string
  spaces: readonly Space[]
  accounts: readonly ManagedAccount[]
  /** Kept by hand in this bank. */
  manual: readonly ManagedAccount[]
  disabled: boolean
  connectBank: ConnectBank | null
  on: AccountActions
  onChooseSpace: (value: string) => void
  onLink: (feed: FeedAccount) => void
  /** One that feeds no Fluxi account. */
  onRename: (feed: FeedAccount, name: string) => void
}) {
  const [showQuiet, setShowQuiet] = useState(false)
  // Where it is shows too, even if it could not go there today.
  const places = spaces.filter((s) => c.destinations.includes(s.id) || s.id === c.spaceId)
  const ended = isEnded(c.status ?? NEVER_CHECKED)
  const rows = c.feedAccounts
    .map((feed) => ({ feed, linked: accounts.find((a) => a.id === feed.accountId) ?? null }))
    // Nothing more comes from an ended one: only what is already in Fluxi matters.
    .filter(({ linked }) => (linked === null ? !ended : !linked.archived))
  // One that feeds a Fluxi account is in use, moved or not.
  const inUse = (r: (typeof rows)[number]) => hasMovement(r.feed) || r.feed.accountId !== null
  const quiet = rows.filter((r) => !inUse(r))
  const row = ({ feed, linked }: (typeof rows)[number]) => (
    <AccountRow
      key={feed.id}
      name={feedAccountName(feed, name, linked)}
      bank={name}
      hints={feed.numberHint ? [feed.numberHint] : []}
      title={feed.name}
      facts={[
        agencyFact(feed, c.feedAccounts),
        ...(linked === null ? ['Não aparece no Fluxi'] : kindOf(linked)),
        cardTrouble(feed.cardStatus ?? null),
      ].filter((fact) => fact !== null)}
      balanceCents={linked?.balanceCents ?? ledgerBalanceOf(feed.type, feed.balanceCents)}
      actions={
        linked === null
          ? [
              {
                label: 'Renomear',
                icon: <Pencil />,
                onSelect: () => onRename(feed, feedAccountName(feed, name, null)),
              },
              { label: 'Usar no Fluxi', icon: <Plus />, onSelect: () => onLink(feed) },
            ]
          : actionsOf(linked, on)
      }
      disabled={disabled}
    />
  )
  const shown = [
    ...rows.filter(inUse).map(row),
    ...manual.map((account) => (
      <AccountRow
        key={account.id}
        name={account.name}
        bank={name}
        hints={account.numberHints}
        facts={[...kindOf(account), ...(account.connected ? [] : ['Manual'])]}
        balanceCents={account.balanceCents}
        actions={actionsOf(account, on)}
        disabled={disabled}
      />
    )),
  ]
  const timeZone = useTimeZone()
  const health = connectionHealth(c.status ?? NEVER_CHECKED, { now: new Date(), timeZone })
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <SettingsGroup
        title={
          <BankTitle name={name} detail={detailOf(c, shown.length + quiet.length)}>
            {!ended && <ConnectionHealthDot health={health} />}
          </BankTitle>
        }
        action={
          // Nowhere else to go: nothing to choose.
          places.some((space) => space.id !== c.spaceId) && (
            <Select
              value={c.spaceId ?? UNASSIGNED}
              onValueChange={onChooseSpace}
              disabled={disabled}
            >
              <SelectTrigger size="sm" className="max-w-40" aria-label={`Espaço de ${name}`}>
                <SelectValue />
              </SelectTrigger>
              {/* At the right edge: opening leftwards leaves room for the names. */}
              <SelectContent align="end">
                <SelectItem value={UNASSIGNED}>Sem espaço</SelectItem>
                {places.map((space) => (
                  <SelectItem key={space.id} value={space.id}>
                    <SpaceIcon icon={space.icon} />
                    {space.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )
        }
      />
      {ended && (
        <SettingsGroup>
          <SettingsItem
            label="Conexão encerrada"
            description="Nada novo chega deste banco. As transações continuam no Fluxi."
          >
            {connectBank !== null && <ReconnectButton bank={connectBank} name={name} />}
          </SettingsItem>
        </SettingsGroup>
      )}
      {!ended && connectBank !== null && health.level === 'error' && (
        <SettingsGroup>
          <SettingsItem label="Conexão com erro" description={health.reason}>
            <ReconnectButton bank={connectBank} name={name} />
          </SettingsItem>
        </SettingsGroup>
      )}
      {shown.length > 0 && <SettingsGroup listLabel={`Contas de ${name}`}>{shown}</SettingsGroup>}
      {quiet.length > 0 && (
        <SettingsGroup
          title="Sem movimento"
          listLabel={showQuiet ? `Contas sem movimento de ${name}` : undefined}
          action={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={showQuiet}
              onClick={() => setShowQuiet((v) => !v)}
            >
              {showQuiet ? 'Esconder' : `Mostrar (${quiet.length})`}
            </Button>
          }
        >
          {showQuiet && quiet.map(row)}
        </SettingsGroup>
      )}
    </div>
  )
}

/** "Mover “Nubank” para Loja?": how many accounts and transactions go along. */
export function MoveDialog({
  move,
  busy,
  onCancel,
  onConfirm,
}: {
  move: PendingMove
  /** The move is in flight: the action spins and the dialog stays open. */
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const accounts = plural(move.connection.accounts.length, 'conta', 'contas')
  const transactions = plural(move.connection.transactionCount, 'transação', 'transações')
  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Mover “{move.name}” para {move.space.name}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {accounts} e {transactions} vão para o espaço {move.space.name}, e a conexão passa a
            aparecer só lá. As contas movidas são vinculadas de novo no espaço {move.space.name}; as
            transações que vieram do banco passam para lá.
            {move.staying > 0 &&
              ` ${plural(move.staying, 'conta manual continua', 'contas manuais continuam')} neste espaço.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction pending={busy} onClick={keepOpen(onConfirm)}>
            Mover
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * What a bank account goes by here: the name the user gave it in Fluxi, else
 * the bank's own without the bank's part (the card's header says it). The last
 * digits show beside it, so a name that already ends with them drops them.
 */
export function feedAccountName(
  feed: Pick<FeedAccount, 'name' | 'type' | 'subtype' | 'numberHint' | 'nickname'>,
  institution: string,
  linked: Pick<ManagedAccount, 'name'> | null,
): string {
  const name = linked?.name ?? feed.nickname ?? feedAccountShortLabel(institution, feed)
  return withoutDigits(name, feed.numberHint ? [feed.numberHint] : [])
}

/** The confirm button runs `action` and leaves closing to it (once the write lands). */
function keepOpen(action: () => void) {
  return (event: React.MouseEvent) => {
    event.preventDefault()
    action()
  }
}
