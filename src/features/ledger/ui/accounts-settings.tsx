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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  SettingsGroup,
  SettingsItem,
  cn,
} from '@cbrl/design'
import { Link2, Plus } from 'lucide-react'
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

  const archive = (account: ManagedAccount, value: boolean) =>
    run(
      () => setAccountArchivedAction({ id: account.id, archived: value }),
      value ? 'Conta arquivada.' : 'Conta de volta às listas.',
      onChanged,
    )

  const [adding, setAdding] = useState(active.length === 0)
  const [showArchived, setShowArchived] = useState(false)
  const newAccount = adding ? null : (
    <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
      <Plus /> Nova conta
    </Button>
  )

  return (
    <div className="grid gap-6">
      {active.length === 0 ? (
        <SettingsGroup title="Contas" action={newAccount}>
          <p className="text-muted-foreground py-2.5 text-sm">
            Nenhuma conta ativa neste espaço. Crie a primeira para começar a lançar transações.
          </p>
        </SettingsGroup>
      ) : (
        banks.map((bank, index) => (
          <SettingsGroup key={bank.id} title={bank.name} action={index === 0 ? newAccount : null}>
            <ul aria-label={bank.name} className="divide-y">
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
            </ul>
          </SettingsGroup>
        ))
      )}

      {adding && (
        <NewAccountForm
          banks={data.banks}
          onCancel={() => setAdding(false)}
          onCreated={() => {
            setAdding(false)
            onChanged?.()
          }}
        />
      )}

      {archived.length > 0 && (
        <Collapsible open={showArchived} onOpenChange={setShowArchived}>
          <SettingsGroup
            title="Arquivadas"
            action={
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm">
                  {showArchived ? 'Esconder' : `Mostrar (${archived.length})`}
                </Button>
              </CollapsibleTrigger>
            }
          >
            <CollapsibleContent>
              <ul className="divide-y" aria-label="Contas arquivadas">
                {archived.map((account) => (
                  <li key={account.id}>
                    <SettingsItem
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
                  </li>
                ))}
              </ul>
            </CollapsibleContent>
          </SettingsGroup>
        </Collapsible>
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
                onClick={() => {
                  archive(archiving, true)
                  setArchiving(null)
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
    <li>
      <SettingsItem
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
          Renomear
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || account.connected}
          onClick={onArchive}
          aria-label={`Arquivar ${account.name}`}
        >
          Arquivar
        </Button>
      </SettingsItem>
    </li>
  )
}

const NEW_BANK = '__new__'
const TYPE_OPTIONS = Object.entries(ACCOUNT_TYPE_LABELS)

/** "Nova conta": the fields as settings rows, created with the small button by the title. */
function NewAccountForm({
  banks,
  onCancel,
  onCreated,
}: {
  banks: AccountsData['banks']
  onCancel: () => void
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
          id: crypto.randomUUID(),
          bankId: isNewBank ? crypto.randomUUID() : bank,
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
    <form
      aria-label="Nova conta"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <SettingsGroup
        title="Nova conta"
        action={
          <span className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              Criar conta
            </Button>
          </span>
        }
      >
        {banks.length > 0 && (
          <SettingsItem label={<label htmlFor="new-account-bank">Banco</label>}>
            <OptionSelect
              id="new-account-bank"
              options={[...banks.map((b) => [b.id, b.name] as const), [NEW_BANK, 'Novo banco…']]}
              value={bank}
              onValueChange={setBank}
            />
          </SettingsItem>
        )}
        {isNewBank && (
          <SettingsItem
            label={
              <label htmlFor="new-account-bank-name">
                {banks.length > 0 ? 'Nome do banco' : 'Banco'}
              </label>
            }
          >
            <Input
              id="new-account-bank-name"
              ref={focusOnMount}
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Ex.: Nubank"
              required
            />
          </SettingsItem>
        )}
        <SettingsItem label={<label htmlFor="new-account-name">Nome da conta</label>}>
          <Input
            id="new-account-name"
            ref={isNewBank ? undefined : focusOnMount}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Conta corrente"
            required
          />
        </SettingsItem>
        <SettingsItem label={<label htmlFor="new-account-type">Tipo</label>}>
          <OptionSelect
            id="new-account-type"
            options={TYPE_OPTIONS}
            value={type}
            onValueChange={setType}
          />
        </SettingsItem>
        <SettingsItem
          label={<label htmlFor="new-account-opening">Saldo inicial</label>}
          description={
            error === null ? undefined : (
              <span id="new-account-error" className="text-destructive">
                {error}
              </span>
            )
          }
        >
          <Input
            id="new-account-opening"
            inputMode="decimal"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            placeholder="0,00"
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : 'new-account-error'}
          />
        </SettingsItem>
      </SettingsGroup>
    </form>
  )
}
