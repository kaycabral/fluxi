'use client'

import { AppBarButton, SheetBar } from '@cbrl/design'
import { Copy, Trash2 } from 'lucide-react'

/**
 * Phones: the entry editor's top bar as the Claude app's sheet bar — ✕, the
 * title, delete/duplicate when editing, and the ✓ that saves (the form's submit).
 */
export function EntrySheetBar({
  editing,
  locked,
  pending,
  onClose,
  onRemove,
  onDuplicate,
}: {
  /** Editing an existing entry (else a new one). */
  editing: boolean
  /** The bank owns the entry: no delete. */
  locked: boolean
  pending: boolean
  onClose: () => void
  onRemove: () => void
  onDuplicate: () => void
}) {
  return (
    <SheetBar
      title={editing ? 'Editar transação' : 'Nova transação'}
      description="Preencha os dados da transação."
      closeLabel="Fechar"
      onClose={onClose}
      submitLabel="Salvar"
      submitDisabled={pending}
      actions={
        editing && (
          <>
            {!locked && (
              <AppBarButton aria-label="Excluir" onClick={onRemove} disabled={pending}>
                <Trash2 />
              </AppBarButton>
            )}
            <AppBarButton aria-label="Duplicar" onClick={onDuplicate} disabled={pending}>
              <Copy />
            </AppBarButton>
          </>
        )
      }
    />
  )
}
