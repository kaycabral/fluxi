'use client'

import {
  deleteAccountAction,
  setAccountArchivedAction,
} from '@/features/ledger/adapters/actions/accounts'
import type { ActionResult } from '@/features/ledger/core/action-result'
import type { ManagedAccount } from '@/features/ledger/core/managed-account'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  CreateDialog,
  Field,
  FieldLabel,
  Input,
} from '@cbrl/design'
import { useState } from 'react'
import { focusOnMount, useAction } from './budget/shared'

type Props = { account: ManagedAccount; onClose: () => void; onDone: () => void }

/** "Renomear", from the "…" of an account; `rename` saves the name typed. */
export function RenameAccountDialog({
  name: current,
  rename,
  onClose,
  onDone,
}: {
  name: string
  rename: (name: string) => Promise<ActionResult>
  onClose: () => void
  onDone: () => void
}) {
  const [pending, run] = useAction()
  const [name, setName] = useState(current)
  const trimmed = name.trim()
  return (
    <CreateDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Renomear conta"
      submitLabel="Salvar"
      canSubmit={trimmed !== '' && trimmed !== current}
      pending={pending}
      onSubmit={() => run(() => rename(trimmed), 'Conta renomeada.', onDone)}
    >
      <Field>
        <FieldLabel htmlFor="rename-account">Nome da conta</FieldLabel>
        <Input
          id="rename-account"
          ref={focusOnMount}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </Field>
    </CreateDialog>
  )
}

/** "Arquivar", saying what stops counting; it stays open, busy, until the account is archived. */
export function ArchiveAccountDialog({ account, onClose, onDone }: Props) {
  const [pending, run] = useAction()
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Arquivar “{account.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            A conta e todas as transações dela deixam de contar em qualquer lugar: saldos, totais,
            orçamento, calendário e lista de transações. Nada é apagado: ao desarquivar, em
            “Arquivadas”, tudo volta como estava.
            {account.connected &&
              ' O banco continua conectado e sincronizando: ao desarquivar, a conta volta em dia.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            pending={pending}
            onClick={(event) => {
              event.preventDefault()
              run(
                () => setAccountArchivedAction({ id: account.id, archived: true }),
                'Conta arquivada.',
                onDone,
              )
            }}
          >
            Arquivar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * "Excluir", of an account with nothing in it; of one the bank feeds, "Não usar
 * no Fluxi": it goes back among the bank's without movement, under its name.
 */
export function DeleteAccountDialog({ account, onClose, onDone }: Props) {
  const [pending, run] = useAction()
  const copy = account.connected
    ? {
        title: `Não usar “${account.name}” no Fluxi?`,
        description:
          'A conta sai do Fluxi e volta para “Sem movimento”, no banco dela, com este nome. Para usar de novo, escolha “Usar no Fluxi”.',
        action: 'Não usar',
        done: 'A conta não aparece mais no Fluxi.',
      }
    : {
        title: `Excluir “${account.name}”?`,
        description:
          'A conta não tem nenhuma transação. Ela é apagada de vez: não dá para desfazer.',
        action: 'Excluir',
        done: 'Conta excluída.',
      }
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            variant={account.connected ? 'default' : 'destructive'}
            pending={pending}
            onClick={(event) => {
              event.preventDefault()
              run(() => deleteAccountAction({ id: account.id }), copy.done, onDone)
            }}
          >
            {copy.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
