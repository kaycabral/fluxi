'use client'

import {
  addAccountAction,
  renameAccountAction,
  setAccountArchivedAction,
  type AccountsData,
  type ManagedAccount,
} from '@/features/ledger/adapters/actions/accounts'
import { formatMoney, parseSignedMoneyInput } from '@/features/ledger/core/format'
import { ACCOUNT_TYPE_LABELS } from '@/features/ledger/core/labels'
import { newId } from '@/lib/uuid'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AppBarActions,
  AppBarButton,
  Button,
  CreateDialog,
  Field,
  FieldError,
  FieldLabel,
  Input,
  SettingsEmpty,
  SettingsGroup,
  SettingsItem,
  cn,
} from '@cbrl/design'
import { Archive, Link2, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { focusOnMount, useAction } from './budget/shared'
import { OptionSelect } from './selects'

/**
 * Configurações → Contas: the current space's accounts by bank, with today's
 * balance. Rename inline, archive (with what it means) and bring back from
 * "Arquivadas". A connected account (a bank feed is mapped to it) cannot be
 * archived until it is unmapped in Conexões. "Nova conta" adds one, in an
 * existing bank or a new one (the way a first account gets in).
 */
export function AccountsSettings({
  data,
  onChanged,
}: {
  data: AccountsData
  onChanged?: () => void
}) {
  const [pending, run] = useAction()
  const [archiving, setArchiving] = useState<ManagedAccount | null>(null)
  const active = data.accounts.filter((a) => !a.archived)
  const archived = data.accounts.filter((a) => a.archived)
  const bankName = (id: string) => data.banks.find((b) => b.id === id)?.name ?? 'Banco'
  const banks = data.banks.filter((b) => active.some((a) => a.bankId === b.id))

  const archive = (account: ManagedAccount, value: boolean, after?: () => void) =>
    run(
      () => setAccountArchivedAction({ id: account.id, archived: value }),
      value ? 'Conta arquivada.' : 'Conta de volta às listas.',
      () => {
        after?.()
        onChanged?.()
      },
    )

  const [adding, setAdding] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  // Larger screens: the button by the first title. Phones: "+" on the app bar.
  const newAccount = (
    <Button variant="outline" size="sm" className="max-md:hidden" onClick={() => setAdding(true)}>
      <Plus /> Nova conta
    </Button>
  )

  return (
    <div className="grid gap-6">
      <AppBarActions>
        <AppBarButton aria-label="Nova conta" onClick={() => setAdding(true)}>
          <Plus />
        </AppBarButton>
      </AppBarActions>
      {active.length === 0 ? (
        <SettingsGroup title="Contas" action={newAccount}>
          <SettingsEmpty>
            Nenhuma conta ativa neste espaço. Crie a primeira para começar a lançar transações.
          </SettingsEmpty>
        </SettingsGroup>
      ) : (
        banks.map((bank, index) => (
          <SettingsGroup
            key={bank.id}
            title={bank.name}
            listLabel={bank.name}
            action={index === 0 ? newAccount : null}
          >
            {active
              .filter((a) => a.bankId === bank.id)
              .map((account) => (
                <AccountRow
                  key={`${account.id}-${account.name}`}
                  account={account}
                  disabled={pending}
                  onRename={(name) =>
                    run(
                      () => renameAccountAction({ id: account.id, name }),
                      'Conta renomeada.',
                      onChanged,
                    )
                  }
                  onArchive={() => setArchiving(account)}
                />
              ))}
          </SettingsGroup>
        ))
      )}

      {/* Mounted on open, so each "Nova conta" starts blank. */}
      {adding && (
        <NewAccountDialog
          banks={data.banks}
          onClose={() => setAdding(false)}
          onCreated={() => {
            setAdding(false)
            onChanged?.()
          }}
        />
      )}

      {archived.length > 0 && (
        <SettingsGroup
          title="Arquivadas"
          listLabel={showArchived ? 'Contas arquivadas' : undefined}
          action={
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={showArchived}
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived ? 'Esconder' : `Mostrar (${archived.length})`}
            </Button>
          }
        >
          {showArchived &&
            archived.map((account) => (
              <SettingsItem
                key={account.id}
                as="li"
                label={`${bankName(account.bankId)} · ${account.name}`}
                description={`${ACCOUNT_TYPE_LABELS[account.type]} · fora dos saldos e totais`}
              >
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => archive(account, false)}
                  aria-label={`Desarquivar ${account.name}`}
                >
                  Desarquivar
                </Button>
              </SettingsItem>
            ))}
        </SettingsGroup>
      )}

      {archiving !== null && (
        <AlertDialog open onOpenChange={(open) => !open && setArchiving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Arquivar “{archiving.name}”?</AlertDialogTitle>
              <AlertDialogDescription>
                A conta e todas as transações dela deixam de contar em qualquer lugar: saldos,
                totais, orçamento, calendário e lista de transações. Nada é apagado: ao desarquivar,
                em “Arquivadas”, tudo volta como estava.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                pending={pending}
                onClick={(event) => {
                  // Stays open, busy, until the account is archived.
                  event.preventDefault()
                  archive(archiving, true, () => setArchiving(null))
                }}
              >
                Arquivar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  )
}

function AccountRow({
  account,
  disabled,
  onRename,
  onArchive,
}: {
  account: ManagedAccount
  disabled: boolean
  onRename: (name: string) => void
  onArchive: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(account.name)
  const save = () => {
    setEditing(false)
    const trimmed = name.trim()
    if (trimmed !== '' && trimmed !== account.name) onRename(trimmed)
    else setName(account.name)
  }
  return (
    <SettingsItem
      as="li"
      label={
        editing ? (
          <Input
            aria-label={`Nome de ${account.name}`}
            value={name}
            ref={focusOnMount}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') {
                setName(account.name)
                setEditing(false)
              }
            }}
          />
        ) : (
          <span className="flex items-center gap-1">
            <span className="truncate">{account.name}</span>
            {account.connected && (
              <Link2 className="text-muted-foreground size-3.5" aria-label="Vinculada ao banco" />
            )}
          </span>
        )
      }
      description={
        <>
          {ACCOUNT_TYPE_LABELS[account.type]} · saldo hoje{' '}
          <span className={cn(account.balanceCents < 0 && 'text-destructive')}>
            {formatMoney(account.balanceCents)}
          </span>
          {account.connected && (account.numberHints?.length ?? 0) > 0 && (
            <> · vinculada a {account.numberHints?.map((h) => `••${h}`).join(', ')}</>
          )}
          {account.connected && (
            <>
              <br />
              Vinculada ao banco: desvincule em Conexões antes de arquivar.
            </>
          )}
        </>
      }
    >
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled}
        onClick={() => setEditing(true)}
        aria-label={`Renomear ${account.name}`}
      >
        {/* Phones: icons, so the row fits the width. */}
        <Pencil className="md:hidden" />
        <span className="max-md:hidden">Renomear</span>
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled || account.connected}
        onClick={onArchive}
        aria-label={`Arquivar ${account.name}`}
      >
        <Archive className="md:hidden" />
        <span className="max-md:hidden">Arquivar</span>
      </Button>
    </SettingsItem>
  )
}

const NEW_BANK = '__new__'
const TYPE_OPTIONS = Object.entries(ACCOUNT_TYPE_LABELS)

/** "Nova conta" in the app's create dialog: an existing bank or a new one. */
function NewAccountDialog({
  banks,
  onClose,
  onCreated,
}: {
  banks: AccountsData['banks']
  onClose: () => void
  onCreated: () => void
}) {
  const [pending, run] = useAction()
  const [bank, setBank] = useState(banks.at(-1)?.id ?? NEW_BANK)
  const [bankName, setBankName] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState('checking')
  const [opening, setOpening] = useState('')
  const [error, setError] = useState<string | null>(null)
  const isNewBank = bank === NEW_BANK

  const submit = () => {
    const openingBalanceCents = parseSignedMoneyInput(opening === '' ? '0' : opening)
    if (openingBalanceCents === null) {
      setError('Saldo inicial inválido.')
      return
    }
    setError(null)
    run(
      () =>
        addAccountAction({
          id: newId(),
          bankId: isNewBank ? newId() : bank,
          newBankName: isNewBank ? bankName : null,
          name,
          type,
          openingBalanceCents,
        }),
      'Conta criada.',
      onCreated,
    )
  }

  return (
    <CreateDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Nova conta"
      submitLabel="Criar conta"
      canSubmit={name.trim() !== '' && (!isNewBank || bankName.trim() !== '')}
      pending={pending}
      onSubmit={submit}
    >
      {banks.length > 0 && (
        <Field>
          <FieldLabel htmlFor="new-account-bank">Banco</FieldLabel>
          <OptionSelect
            id="new-account-bank"
            options={[...banks.map((b) => [b.id, b.name] as const), [NEW_BANK, 'Novo banco…']]}
            value={bank}
            onValueChange={setBank}
          />
        </Field>
      )}
      {isNewBank && (
        <Field>
          <FieldLabel htmlFor="new-account-bank-name">
            {banks.length > 0 ? 'Nome do banco' : 'Banco'}
          </FieldLabel>
          <Input
            id="new-account-bank-name"
            ref={focusOnMount}
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            placeholder="Ex.: Nubank"
            required
          />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="new-account-name">Nome da conta</FieldLabel>
        <Input
          id="new-account-name"
          ref={isNewBank ? undefined : focusOnMount}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex.: Conta corrente"
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="new-account-type">Tipo</FieldLabel>
        <OptionSelect
          id="new-account-type"
          options={TYPE_OPTIONS}
          value={type}
          onValueChange={setType}
        />
      </Field>
      <Field data-invalid={error !== null || undefined}>
        <FieldLabel htmlFor="new-account-opening">Saldo inicial</FieldLabel>
        <Input
          id="new-account-opening"
          inputMode="decimal"
          value={opening}
          onChange={(e) => setOpening(e.target.value)}
          placeholder="0,00"
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : 'new-account-error'}
        />
        {error !== null && <FieldError id="new-account-error">{error}</FieldError>}
      </Field>
    </CreateDialog>
  )
}
