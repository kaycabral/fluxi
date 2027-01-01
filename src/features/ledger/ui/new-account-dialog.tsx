'use client'

import { addAccountAction } from '@/features/ledger/adapters/actions/accounts'
import { parseSignedMoneyInput } from '@/features/ledger/core/format'
import { ACCOUNT_TYPE_LABELS } from '@/features/ledger/core/labels'
import type { Bank } from '@/features/ledger/core/types'
import { newId } from '@/lib/uuid'
import { CreateDialog, Field, FieldError, FieldLabel, Input } from '@cbrl/design'
import { useState } from 'react'
import { focusOnMount, useAction } from './budget/shared'
import { OptionSelect } from './selects'

const NEW_BANK = '__new__'
const TYPE_OPTIONS = Object.entries(ACCOUNT_TYPE_LABELS)

/** "Nova conta" in the app's create dialog: an existing bank or a new one. */
export function NewAccountDialog({
  banks,
  onClose,
  onCreated,
}: {
  banks: readonly Bank[]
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
