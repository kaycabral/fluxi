'use server'

import { accounts } from '@/features/ledger/adapters/accounts.use-cases'
import { formText, type ActionResult, type FormState } from '@/features/ledger/core/action-result'
import { parseSignedMoneyInput } from '@/features/ledger/core/format'
import { asViewer } from '@/features/spaces/adapters/as-viewer'

/**
 * Banks and accounts, as `<form action>` handlers for `useActionState`: they
 * work before hydration (progressive enhancement). The `intent` field picks
 * create vs update; ids for creates are minted on the server render, so a
 * resubmitted form is a no-op.
 */

function failed(error: string): FormState {
  return { ok: false, error, savedAt: 0 }
}

function formState(result: ActionResult): FormState {
  return result.ok ? { ok: true, error: null, savedAt: Date.now() } : failed(result.error)
}

export async function saveBankAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const input = { id: formText(formData, 'id'), name: formText(formData, 'name') }
  const isCreate = formText(formData, 'intent') === 'create'
  return formState(await asViewer(isCreate ? accounts.createBank : accounts.updateBank, input))
}

export async function saveAccountAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const opening = parseSignedMoneyInput(formText(formData, 'openingBalance') || '0')
  if (opening === null) return failed('Saldo inicial inválido.')
  const common = {
    id: formText(formData, 'id'),
    name: formText(formData, 'name'),
    type: formText(formData, 'type'),
    openingBalanceCents: opening,
  }
  return formState(
    formText(formData, 'intent') === 'create'
      ? await asViewer(accounts.create, { ...common, bankId: formText(formData, 'bankId') })
      : await asViewer(accounts.update, {
          ...common,
          archived: formText(formData, 'active') !== 'on',
        }),
  )
}

/** Rename an account of the current space. */
export async function renameAccountAction(input: unknown): Promise<ActionResult> {
  return asViewer(accounts.rename, input)
}

/**
 * Configurações → "Nova conta": the account, in an existing bank or in a new
 * one (created first, with the given id). Everything is validated before
 * anything is written; ids come from the client, so a retry is a no-op.
 */
export async function addAccountAction(input: unknown): Promise<ActionResult> {
  return asViewer(accounts.add, input)
}

/** Archive or unarchive an account of the current space. */
export async function setAccountArchivedAction(input: unknown): Promise<ActionResult> {
  return asViewer(accounts.archive, input)
}

/** Delete an account of the current space that has nothing in it. */
export async function deleteAccountAction(input: unknown): Promise<ActionResult> {
  return asViewer(accounts.delete, input)
}
