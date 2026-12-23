'use client'

import { useTimeZone } from '@/components/time-zone'
import {
  connectionHealth,
  NEVER_CHECKED,
  type ConnectionStatus,
} from '@/features/bank-feed/core/health'
import {
  connectionInstitution,
  feedAccountLabel,
  feedAccountShortLabel,
} from '@/features/bank-feed/core/institution'
import { compatibleTypes, ledgerBalanceOf } from '@/features/bank-feed/core/mapping'
import type { CardStatus, HolderType } from '@/features/bank-feed/core/pluggy'
import { feedAccountStatusLine } from '@/features/bank-feed/core/status'
import { BankLogo } from '@/features/bank-feed/ui/bank-logo'
import { ConnectionHealthDot } from '@/features/bank-feed/ui/connection-health-dot'
import { formatMoney } from '@/features/ledger/core/format'
import { useAction } from '@/features/ledger/ui/budget/shared'
import {
  assignFeedItemAction,
  createConnectionSpaceAction,
  mapFeedAccountAction,
} from '@/features/spaces/adapters/actions/spaces'
import { switcherSpaces, type Space } from '@/features/spaces/core/space'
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
  SettingsEmpty,
  SettingsGroup,
  SettingsItem,
} from '@cbrl/design'
import { Building2 } from 'lucide-react'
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
  accountId: string | null
  /** Who decided the mapping (`auto` / `manual`; null = nobody yet). */
  mappingSource?: 'auto' | 'manual' | null
  entryCount: number
  /** Bank transactions stored for it (none and a zero balance = "sem movimento"). */
  transactionCount: number
  /** Date of its latest stored transaction (`YYYY-MM-DD`); null = none in the last 12 months. */
  lastMovement?: string | null
  /** A card's status from Pluggy; null for bank accounts or when unknown. */
  cardStatus?: CardStatus | null
  /** Holder kind (`person`/`company`); null/absent when unknown. */
  holderType?: HolderType | null
}

/** A fluxi account the mapping picker offers (see `MappableAccount`). */
export type MappableAccount = {
  id: string
  spaceId: string
  bankName: string
  name: string
  type: string
}

/** A bank connection as the settings list shows it (see `listFeedItems`). */
export type BankConnection = {
  itemId: string
  label: string | null
  spaceId: string | null
  /** Who chose the space (`auto` = routed by the sync from the holder, `manual` = the user). */
  spaceSource?: 'auto' | 'manual' | null
  /** Offered name for a new space (a company connection nobody routed yet). */
  suggestedSpaceName?: string | null
  accounts: string[]
  transactionCount: number
  feedAccounts: FeedAccount[]
  /** Health the sync last recorded; absent = never checked. */
  status?: ConnectionStatus
}

const NOT_MAPPED = 'none'
const CREATE = 'create'

type MapTarget = { kind: 'account'; accountId: string } | { kind: 'create' } | { kind: 'none' }

function targetOf(value: string): MapTarget {
  if (value === NOT_MAPPED) return { kind: 'none' }
  if (value === CREATE) return { kind: 'create' }
  return { kind: 'account', accountId: value }
}

/** A remap/unmap waiting for confirmation: it deletes what the feed account created. */
type PendingMap = { feed: FeedAccount; label: string; target: MapTarget; targetName: string }

const UNASSIGNED = 'none'

/** A move waiting for the user's confirmation. */
type PendingMove = { connection: BankConnection; name: string; space: Space }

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

/**
 * "Conexões": one settings group per Open Finance connection: the institution, the
 * space its data goes to (unassigned = not synced) and its bank accounts with
 * the Fluxi account each one feeds ("→ Itaú · Conta"); accounts without any
 * movement are folded away. Accounts are linked automatically once the
 * connection has a space; "Trocar conta" is the manual override. Moving a
 * connection to another space takes everything already synced from it along,
 * so it asks first; pausing keeps the data where it is.
 */
export function BankConnections({
  connections,
  spaces,
  accounts = [],
  onChanged,
}: {
  connections: readonly BankConnection[]
  spaces: readonly Space[]
  /** Active fluxi accounts (every space) for "Conta no Fluxi". */
  accounts?: readonly MappableAccount[]
  /** After a successful change (the settings modal reloads its data). */
  onChanged?: () => void
}) {
  const [pending, run] = useAction()
  const [move, setMove] = useState<PendingMove | null>(null)
  const [remap, setRemap] = useState<PendingMap | null>(null)
  const map = (feed: FeedAccount, target: MapTarget, after?: () => void) =>
    run(
      () => mapFeedAccountAction({ feedAccountId: feed.id, target }),
      target.kind === 'none' ? 'Conta desvinculada.' : 'Conta vinculada.',
      () => {
        after?.()
        onChanged?.()
      },
    )
  const chooseAccount = (feed: FeedAccount, label: string, value: string, targetName: string) => {
    const target = targetOf(value)
    if (feed.accountId !== null && feed.entryCount > 0) {
      setRemap({ feed, label, target, targetName })
    } else map(feed, target)
  }
  const options = switcherSpaces(spaces)
  const assign = (itemId: string, spaceId: string | null, after?: () => void) =>
    run(
      () => assignFeedItemAction({ itemId, spaceId }),
      spaceId === null ? 'Conexão pausada.' : 'Espaço da conexão atualizado.',
      () => {
        after?.()
        onChanged?.()
      },
    )
  const createSpaceFor = (connection: BankConnection, spaceName: string) =>
    run(
      () => createConnectionSpaceAction({ itemId: connection.itemId, name: spaceName }),
      `Espaço “${spaceName}” criado.`,
      onChanged,
    )
  const choose = (connection: BankConnection, name: string, value: string) => {
    const space = options.find((s) => s.id === value)
    // "Sem espaço" (`UNASSIGNED`) matches no space: pause, keeping the data.
    if (space === undefined) return assign(connection.itemId, null)
    const hasData = connection.accounts.length > 0 || connection.transactionCount > 0
    if (hasData) setMove({ connection, name, space })
    else assign(connection.itemId, space.id)
  }

  return (
    <>
      {connections.length === 0 ? (
        <SettingsGroup title="Conexões">
          <SettingsEmpty>Nenhuma conexão ainda.</SettingsEmpty>
        </SettingsGroup>
      ) : (
        <ul className="grid min-w-0 gap-6" aria-label="Conexões">
          {connections.map((c, index) => {
            const name = connectionName(c, index)
            return (
              <li key={c.itemId} className="min-w-0">
                <ConnectionCard
                  connection={c}
                  name={name}
                  spaces={options}
                  accounts={accounts}
                  disabled={pending}
                  onChooseSpace={(value) => choose(c, name, value)}
                  onCreateSpace={(spaceName) => createSpaceFor(c, spaceName)}
                  onChooseAccount={chooseAccount}
                />
              </li>
            )
          })}
        </ul>
      )}
      {remap !== null && (
        <RemapDialog
          pending={remap}
          busy={pending}
          onCancel={() => setRemap(null)}
          onConfirm={() => map(remap.feed, remap.target, () => setRemap(null))}
        />
      )}
      {move !== null && (
        <MoveDialog
          move={move}
          busy={pending}
          onCancel={() => setMove(null)}
          onConfirm={() => assign(move.connection.itemId, move.space.id, () => setMove(null))}
        />
      )}
    </>
  )
}

type ChooseAccount = (feed: FeedAccount, label: string, value: string, targetName: string) => void

/** A connection: header (institution + space) and its bank accounts. */
function ConnectionCard({
  connection: c,
  name,
  spaces,
  accounts,
  disabled,
  onChooseSpace,
  onCreateSpace,
  onChooseAccount,
}: {
  connection: BankConnection
  name: string
  spaces: readonly Space[]
  accounts: readonly MappableAccount[]
  disabled: boolean
  onChooseSpace: (value: string) => void
  onCreateSpace?: (name: string) => void
  onChooseAccount: ChooseAccount
}) {
  const [showQuiet, setShowQuiet] = useState(false)
  const active = c.feedAccounts.filter(hasMovement)
  const quiet = c.feedAccounts.filter((f) => !hasMovement(f))
  const row = (feed: FeedAccount) => (
    <FeedAccountRow
      key={feed.id}
      feed={feed}
      institution={name}
      linked={accounts.find((a) => a.id === feed.accountId) ?? null}
      accounts={accounts.filter(
        (a) => a.spaceId === c.spaceId && compatibleTypes(feed.type).some((t) => t === a.type),
      )}
      disabled={disabled}
      onChoose={onChooseAccount}
    />
  )
  let summary = 'Sem espaço: não sincroniza'
  if (c.spaceId !== null) {
    summary =
      c.feedAccounts.length === 0
        ? 'Nenhuma conta sincronizada ainda'
        : plural(c.feedAccounts.length, 'conta', 'contas')
    if (c.spaceSource === 'auto') summary += ' · espaço escolhido pelo titular'
  }
  const timeZone = useTimeZone()
  const suggestion = c.spaceId === null ? (c.suggestedSpaceName ?? null) : null
  const header = (
    <SettingsGroup
      title={
        <span className="flex min-w-0 items-center gap-2">
          <BankLogo name={name} className="shrink-0" />
          <span className="truncate">{name}</span>
          <ConnectionHealthDot
            health={connectionHealth(c.status ?? NEVER_CHECKED, { now: new Date(), timeZone })}
          />
        </span>
      }
    >
      <SettingsItem label="Espaço" description={summary}>
        <Select value={c.spaceId ?? UNASSIGNED} onValueChange={onChooseSpace} disabled={disabled}>
          <SelectTrigger size="sm" aria-label={`Espaço de ${name}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={UNASSIGNED}>Sem espaço (não sincroniza)</SelectItem>
            {spaces.map((space) => (
              <SelectItem key={space.id} value={space.id}>
                <SpaceIcon icon={space.icon} />
                {space.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsItem>
      {suggestion !== null && onCreateSpace !== undefined && (
        <SettingsItem
          label="Conta de empresa"
          description="Crie um espaço para ela ou escolha um existente."
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => onCreateSpace(suggestion)}
          >
            <Building2 aria-hidden />
            Criar espaço “{suggestion}”
          </Button>
        </SettingsItem>
      )}
    </SettingsGroup>
  )
  return (
    <div className="grid gap-2">
      {header}
      {c.spaceId !== null && active.length > 0 && (
        <SettingsGroup listLabel={`Contas de ${name}`}>{active.map(row)}</SettingsGroup>
      )}
      {c.spaceId !== null && quiet.length > 0 && (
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
              {showQuiet
                ? 'Esconder contas sem movimento'
                : `+${plural(quiet.length, 'conta sem movimento', 'contas sem movimento')}`}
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
function MoveDialog({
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
            {accounts} e {transactions} vão para o espaço {move.space.name}. As contas movidas são
            vinculadas de novo no espaço {move.space.name}; as transações que vieram do banco passam
            para lá.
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
 * One bank account of a connection: its name, kind, bank balance and the
 * Fluxi account it feeds ("→ Itaú · Conta"); "Trocar conta" opens the picker.
 */
function FeedAccountRow({
  feed,
  institution,
  linked,
  accounts,
  disabled,
  onChoose,
}: {
  feed: FeedAccount
  institution: string
  linked: MappableAccount | null
  accounts: readonly MappableAccount[]
  disabled: boolean
  onChoose: ChooseAccount
}) {
  const [editing, setEditing] = useState(false)
  const label = feedAccountLabel(institution, feed)
  const nameOf = (value: string) => {
    if (value === NOT_MAPPED) return 'nenhuma conta'
    if (value === CREATE) return `uma conta nova “${label}”`
    return accounts.find((a) => a.id === value)?.name ?? 'outra conta'
  }
  let target = 'Não vinculada: não aparece no Fluxi'
  if (linked !== null) target = `→ ${linked.bankName} · ${linked.name}`
  else if (feed.accountId !== null) target = '→ conta arquivada'
  return (
    <SettingsItem
      as="li"
      label={
        <span title={feed.name}>
          {feedAccountShortLabel(institution, feed)}
          {feed.numberHint ? (
            <span className="text-muted-foreground"> ••{feed.numberHint}</span>
          ) : null}
        </span>
      }
      description={
        <>
          Saldo {formatMoney(ledgerBalanceOf(feed.type, feed.balanceCents))} ·{' '}
          {feedAccountStatusLine({
            lastMovement: feed.lastMovement ?? null,
            cardStatus: feed.cardStatus ?? null,
          })}
          <br />
          <span>{target}</span>
        </>
      }
    >
      {editing ? (
        <Select
          value={feed.accountId ?? NOT_MAPPED}
          onValueChange={(value) => {
            setEditing(false)
            onChoose(feed, label, value, nameOf(value))
          }}
          disabled={disabled}
        >
          <SelectTrigger size="sm" aria-label={`Conta no Fluxi de ${label}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NOT_MAPPED}>Não vincular</SelectItem>
            {accounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.bankName} · {a.name}
              </SelectItem>
            ))}
            <SelectItem value={CREATE}>Criar conta</SelectItem>
          </SelectContent>
        </Select>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setEditing(true)}
          disabled={disabled}
          aria-label={`Trocar conta de ${label}`}
        >
          Trocar conta
        </Button>
      )}
    </SettingsItem>
  )
}

/** Changing or removing a mapping deletes the entries this bank account created. */
function RemapDialog({
  pending,
  busy,
  onCancel,
  onConfirm,
}: {
  pending: PendingMap
  /** The change is in flight: the action spins and the dialog stays open. */
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const entries = plural(pending.feed.entryCount, 'transação', 'transações')
  const unmap = pending.target.kind === 'none'
  return (
    <AlertDialog open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {unmap
              ? `Desvincular “${pending.label}”?`
              : `Vincular “${pending.label}” a ${pending.targetName}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            As {entries} que vieram desta conta do banco serão apagadas
            {unmap ? '' : ' e criadas de novo na conta escolhida'}. O saldo inicial da conta
            anterior fica como está.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction pending={busy} onClick={keepOpen(onConfirm)}>
            {unmap ? 'Desvincular' : 'Vincular'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The confirm button runs `action` and leaves closing to it (once the write lands). */
function keepOpen(action: () => void) {
  return (event: React.MouseEvent) => {
    event.preventDefault()
    action()
  }
}
