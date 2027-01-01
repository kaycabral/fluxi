'use client'

import { saveAccountAction, saveBankAction } from '@/features/ledger/adapters/actions/accounts'
import { INITIAL_FORM_STATE, type FormState } from '@/features/ledger/core/action-result'
import { monthLabel, signedCentsToInput } from '@/features/ledger/core/format'
import { ACCOUNT_TYPE_LABELS } from '@/features/ledger/core/labels'
import type { Month } from '@/features/ledger/core/month'
import type { Account, Bank } from '@/features/ledger/core/types'
import { newId } from '@/lib/uuid'
import {
  Button,
  CreateDialog,
  EmptyState,
  Field,
  FieldLabel,
  GroupedList,
  GroupedListItem,
  Input,
  Label,
  PageHeader,
  StatCard,
  Switch,
} from '@cbrl/design'
import { Landmark, Plus } from 'lucide-react'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Money } from './money'
import { OptionSelect } from './selects'

const TYPE_OPTIONS = Object.entries(ACCOUNT_TYPE_LABELS)

export type AccountsViewProps = {
  banks: Bank[]
  accounts: Account[]
  firstMonth: Month
  laterMonth: Month
  firstClosing: Record<string, number> | null
  laterClosing: Record<string, number> | null
}

/** What the dialogs edit: a bank (new or renamed) or an account (new in a bank, or existing). */
type Editing =
  { kind: 'bank'; bank: Bank | null } | { kind: 'account'; bankId: string; account: Account | null }

/** Runs a form action from a dialog: toast on error, close on success. */
function useDialogSave(onSaved: () => void) {
  const [pending, startTransition] = useTransition()
  const save = (
    action: (prev: FormState, data: FormData) => Promise<FormState>,
    data: FormData,
    success: string,
  ) =>
    startTransition(async () => {
      const result = await action(INITIAL_FORM_STATE, data)
      if (result.error !== null) {
        toast.error(result.error)
        return
      }
      toast.success(success)
      onSaved()
    })
  return { pending, save }
}

function BankDialog({ bank, onClose }: { bank: Bank | null; onClose: () => void }) {
  const [id] = useState(() => bank?.id ?? newId())
  const [name, setName] = useState(bank?.name ?? '')
  const { pending, save } = useDialogSave(onClose)
  return (
    <CreateDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={bank === null ? 'Novo banco' : 'Renomear banco'}
      submitLabel={bank === null ? 'Criar' : 'Salvar'}
      canSubmit={name.trim() !== '' && name !== bank?.name}
      dirty={name !== (bank?.name ?? '')}
      pending={pending}
      onSubmit={(data) => {
        if (bank === null) data.set('intent', 'create')
        save(saveBankAction, data, bank === null ? 'Banco criado.' : 'Banco salvo.')
      }}
    >
      <input type="hidden" name="id" value={id} />
      <Field>
        <FieldLabel htmlFor="bank-name">Nome</FieldLabel>
        <Input
          id="bank-name"
          name="name"
          placeholder="Ex.: Nubank"
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
    </CreateDialog>
  )
}

function AccountDialog({
  banks,
  bankId: initialBankId,
  account,
  onClose,
}: {
  banks: Bank[]
  bankId: string
  account: Account | null
  onClose: () => void
}) {
  const [id] = useState(() => account?.id ?? newId())
  // The select hands back a string; the action validates the type.
  const type: string = account?.type ?? 'checking'
  const initial = {
    bankId: initialBankId,
    name: account?.name ?? '',
    type,
    opening: account === null ? '' : signedCentsToInput(account.openingBalanceCents),
    active: account === null ? true : !account.archived,
  }
  const [values, setValues] = useState(initial)
  const set = (patch: Partial<typeof initial>) => setValues((v) => ({ ...v, ...patch }))
  const { pending, save } = useDialogSave(onClose)
  const creating = account === null
  const dirty = JSON.stringify(values) !== JSON.stringify(initial)
  return (
    <CreateDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={creating ? 'Nova conta' : account.name}
      submitLabel={creating ? 'Criar' : 'Salvar'}
      canSubmit={values.name.trim() !== '' && (creating || dirty)}
      dirty={dirty}
      pending={pending}
      onSubmit={(data) => {
        if (creating) data.set('intent', 'create')
        save(saveAccountAction, data, creating ? 'Conta criada.' : 'Conta salva.')
      }}
    >
      <input type="hidden" name="id" value={id} />
      {creating && (
        <Field>
          <FieldLabel htmlFor="account-bank">Banco</FieldLabel>
          <input type="hidden" name="bankId" value={values.bankId} />
          <OptionSelect
            id="account-bank"
            options={banks.map((b) => [b.id, b.name] as const)}
            value={values.bankId}
            onValueChange={(bankId) => set({ bankId })}
          />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="account-name">Nome</FieldLabel>
        <Input
          id="account-name"
          name="name"
          placeholder="Ex.: Conta corrente"
          autoComplete="off"
          value={values.name}
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
        <Field>
          <FieldLabel htmlFor="account-type">Tipo</FieldLabel>
          <input type="hidden" name="type" value={values.type} />
          <OptionSelect
            id="account-type"
            options={TYPE_OPTIONS}
            value={values.type}
            onValueChange={(type) => set({ type })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="account-opening">Saldo inicial</FieldLabel>
          <Input
            id="account-opening"
            name="openingBalance"
            inputMode="decimal"
            placeholder="0,00"
            className="tabular-nums"
            value={values.opening}
            onChange={(e) => set({ opening: e.target.value })}
          />
        </Field>
      </div>
      <p className="text-muted-foreground text-xs">
        O que havia na conta quando a contagem começa. Cartão de crédito começa em zero e fica
        negativo com as compras.
      </p>
      {!creating && (
        <div className="flex items-center gap-2">
          {values.active && <input type="hidden" name="active" value="on" />}
          <Switch
            id="account-active"
            checked={values.active}
            onCheckedChange={(active) => set({ active })}
          />
          <Label htmlFor="account-active" className="font-normal">
            Ativa
          </Label>
        </div>
      )}
    </CreateDialog>
  )
}

/** "Bancos e contas": the projected totals, then each bank's accounts; edits open a dialog. */
export function AccountsView(props: AccountsViewProps) {
  const { banks, accounts, firstClosing, laterClosing } = props
  const [editing, setEditing] = useState<Editing | null>(null)
  const labels = { first: monthLabel(props.firstMonth), later: monthLabel(props.laterMonth) }
  const sum = (balances: Record<string, number> | null, ids: string[]) =>
    balances === null ? null : ids.reduce((total, id) => total + (balances[id] ?? 0), 0)
  const money = (cents: number | null) => (cents === null ? '–' : <Money cents={cents} tone />)
  const activeIds = accounts.filter((a) => !a.archived).map((a) => a.id)
  const close = () => setEditing(null)

  return (
    <>
      <PageHeader
        title="Bancos e contas"
        primaryAction={{
          label: 'Novo banco',
          icon: Plus,
          onSelect: () => setEditing({ kind: 'bank', bank: null }),
        }}
      />
      {activeIds.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <StatCard
            label={`Saldo total no fim de ${labels.first}`}
            value={money(sum(firstClosing, activeIds))}
          />
          <StatCard
            label={`Saldo total no fim de ${labels.later}`}
            value={money(sum(laterClosing, activeIds))}
          />
        </div>
      )}
      {banks.length === 0 && (
        <EmptyState
          icon={<Landmark />}
          title="Nenhum banco ainda"
          description="Cadastre um banco e as contas dele para começar a projetar o saldo."
          action={{ label: 'Novo banco', onClick: () => setEditing({ kind: 'bank', bank: null }) }}
        />
      )}
      {banks.map((bank) => {
        const own = accounts.filter((a) => a.bankId === bank.id)
        return (
          <GroupedList
            key={bank.id}
            aria-label={bank.name}
            title={bank.name}
            footer={
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={() => setEditing({ kind: 'bank', bank })}
              >
                Renomear {bank.name}
              </Button>
            }
          >
            {own.map((account) => (
              <GroupedListItem
                key={account.id}
                className={account.archived ? 'opacity-60' : undefined}
                description={[
                  ACCOUNT_TYPE_LABELS[account.type],
                  account.archived ? 'arquivada' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                value={
                  <span className="grid text-right">
                    {money(firstClosing?.[account.id] ?? null)}
                    <span className="text-muted-foreground text-xs">Fim de {labels.first}</span>
                  </span>
                }
                accessory="chevron"
                onClick={() => setEditing({ kind: 'account', bankId: bank.id, account })}
              >
                {account.name}
              </GroupedListItem>
            ))}
            <GroupedListItem
              icon={<Plus />}
              onClick={() => setEditing({ kind: 'account', bankId: bank.id, account: null })}
            >
              Nova conta
            </GroupedListItem>
          </GroupedList>
        )
      })}
      {editing?.kind === 'bank' && <BankDialog bank={editing.bank} onClose={close} />}
      {editing?.kind === 'account' && (
        <AccountDialog
          banks={banks}
          bankId={editing.bankId}
          account={editing.account}
          onClose={close}
        />
      )}
    </>
  )
}
