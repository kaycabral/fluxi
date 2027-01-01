/** Result of a ledger server action, shaped for the UI (pt-BR messages). */
/**
 * `undo`: the token that undoes the action ("Desfazer"), when it is undoable.
 * `split`: the id of the series that took over from the edited one.
 */
export type ActionResult =
  | { ok: true; undo?: string; split?: string }
  | { ok: false; error: string; scopeRequired?: boolean }

/** State of a `useActionState` form. `savedAt` changes on every success. */
export type FormState = { ok: boolean; error: string | null; savedAt: number }

export const INITIAL_FORM_STATE: FormState = { ok: false, error: null, savedAt: 0 }

export type WriteFailureReason =
  | 'not_found'
  | 'invalid_reference'
  | 'scope_required'
  | 'no_occurrence'
  | 'over_budget'
  | 'undo_expired'
  | 'duplicate_version'
  | 'color_taken'
  | 'last_version'
  | 'bank_locked'
  | 'account_connected'
  | 'account_in_use'
  | 'stale'

const MESSAGES: Record<WriteFailureReason, string> = {
  not_found: 'Não encontrado. Atualize a página e tente de novo.',
  invalid_reference: 'Conta, banco ou categoria inválida.',
  scope_required: 'Escolha onde aplicar a mudança.',
  no_occurrence: 'Essa transação não ocorre nesse mês.',
  over_budget: 'A soma dos grupos não pode passar de 100%.',
  undo_expired: 'Não dá mais para desfazer essa ação.',
  color_taken: 'Outro grupo já usa essa cor. Escolha outra.',
  duplicate_version: 'Já existe uma versão começando nesse mês.',
  last_version: 'O orçamento precisa de pelo menos uma versão.',
  account_connected: 'A conta conectada ao banco é a que fica. Atualize a página e tente de novo.',
  account_in_use: 'Esta conta tem transações ou um objetivo, e por isso não pode ser excluída.',
  stale: 'Esta transação mudou enquanto você editava. Atualize a página e tente de novo.',
  bank_locked:
    'Vem do banco: valor, data, conta, tipo, repetição e pagamento não podem ser alterados, nem a transação excluída.',
}

export const SESSION_EXPIRED = 'Sessão expirada. Entre novamente.'

export function failureResult(reason: WriteFailureReason): ActionResult {
  return reason === 'scope_required'
    ? { ok: false, error: MESSAGES[reason], scopeRequired: true }
    : { ok: false, error: MESSAGES[reason] }
}

/** Text value of a form field ('' when absent or a file). */
export function formText(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}
