'use client'

import { ACCOUNT_TYPE_LABELS } from '@/features/ledger/core/labels'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import { useAction } from '@/features/ledger/ui/budget/shared'
import { OptionSelect } from '@/features/ledger/ui/selects'
import {
  mergeAccountsAction,
  previewMergeAction,
  type MergePreview,
} from '@/features/spaces/adapters/actions/spaces'
import { CreateDialog, Field, FieldError, FieldLabel } from '@cbrl/design'
import { useState, useTransition } from 'react'

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

const nameOf = (account: ManagedAccount) => `${account.bankName} · ${account.name}`

/** Its kind tells two accounts of a bank apart. */
const optionOf = (account: ManagedAccount) =>
  [nameOf(account), ACCOUNT_TYPE_LABELS[account.type], account.archived ? 'arquivada' : '']
    .filter(Boolean)
    .join(' · ')

/**
 * "Juntar": bring what was kept by hand into `into`, the account the bank
 * feeds. Which one matches is the user's choice (nothing is guessed from
 * names); it shows how many transactions move and that there is no undo.
 */
export function MergeAccountDialog({
  into,
  candidates,
  onClose,
  onMerged,
}: {
  into: ManagedAccount
  /** The accounts without a bank feed of the same space. */
  candidates: readonly ManagedAccount[]
  onClose: () => void
  onMerged: () => void
}) {
  const [pending, run] = useAction()
  const [loading, startPreview] = useTransition()
  const [fromId, setFromId] = useState('')
  const [read, setRead] = useState<{ fromId: string; preview: MergePreview } | null>(null)
  // An answer about an account chosen before this one says nothing.
  const preview = read?.fromId === fromId ? read.preview : null
  const from = candidates.find((a) => a.id === fromId)
  const ready = preview?.ok === true && !loading

  const choose = (id: string) => {
    setFromId(id)
    if (id === '') return
    startPreview(async () => {
      const preview = await previewMergeAction({ fromId: id, intoId: into.id })
      setRead({ fromId: id, preview })
    })
  }

  return (
    <CreateDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Juntar em “${nameOf(into)}”`}
      submitLabel="Juntar"
      canSubmit={ready}
      pending={pending}
      onSubmit={() =>
        run(() => mergeAccountsAction({ fromId, intoId: into.id }), 'Contas juntadas.', onMerged)
      }
    >
      <Field data-invalid={preview?.ok === false || undefined}>
        <FieldLabel htmlFor="merge-account">Conta manual</FieldLabel>
        <OptionSelect
          id="merge-account"
          options={[['', 'Escolha…'], ...candidates.map((a) => [a.id, optionOf(a)] as const)]}
          value={fromId}
          onValueChange={choose}
        />
        {preview?.ok === false && <FieldError>{preview.error}</FieldError>}
      </Field>
      {from !== undefined && ready && (
        <div className="text-muted-foreground grid gap-2 text-sm" aria-live="polite">
          <p>
            {plural(preview.moved, 'transação vai', 'transações vão')} para{' '}
            <strong className="text-foreground">{nameOf(into)}</strong>, e{' '}
            <strong className="text-foreground">{nameOf(from)}</strong> deixa de existir.
          </p>
          {preview.dropped > 0 && (
            <p>
              {plural(
                preview.dropped,
                'transferência entre as duas será excluída',
                'transferências entre as duas serão excluídas',
              )}
              .
            </p>
          )}
          <p>O que você lançou à mão e o banco também trouxe vai aparecer duas vezes.</p>
          <p className="text-foreground font-medium">Não dá para desfazer.</p>
        </div>
      )}
    </CreateDialog>
  )
}
