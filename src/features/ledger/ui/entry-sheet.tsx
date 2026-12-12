'use client'

import { findSimilarAction } from '@/features/ledger/adapters/actions/categorize'
import {
  createEntryAction,
  deleteEntryAction,
  flipBankSignAction,
  updateEntryAction,
} from '@/features/ledger/adapters/actions/entries'
import { findSamePartyAction } from '@/features/ledger/adapters/actions/rename'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { INCOME_CATEGORY_GROUP } from '@/features/ledger/core/defaults'
import {
  amountLabel,
  defaultBudgetGroupOf,
  deleteMonthOf,
  describeOccurrenceChange,
  installmentsHint,
  isEmptyPatch,
  isOccurrenceEdit,
  occurrencePatchOf,
  valuesToFields,
  type EditTarget,
  type EntryFormValues,
} from '@/features/ledger/core/entry-form'
import { monthLabel } from '@/features/ledger/core/format'
import type { EntryFields } from '@/features/ledger/core/schemas'
import type { EditScope } from '@/features/ledger/core/scoped-edit'
import { counterpartyLabel, counterpartyOf, type EntryKind } from '@/features/ledger/core/types'
import type { LedgerRefs } from '@/features/ledger/core/view'
import { newId } from '@/lib/uuid'
import {
  Button,
  CreateDialog,
  DateField,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
} from '@cbrl/design'
import { ArrowDownUp, Copy } from 'lucide-react'
import { useState, useTransition } from 'react'
import { KindToggle, PartsEditor, RefundCheckbox, TagsField } from './entry-fields'
import { MoneyInput } from './money-input'
import { PaidField } from './paid-controls'
import { PartyDialog, partyOfferWorthIt, type PartyOffer } from './party-dialog'
import { RepeatField } from './repeat-field'
import type { ScopeRequest } from './scope-dialog'
import { AccountSelect, BudgetGroupSelect, CategorySelect } from './selects'
import { SimilarDialog, type SimilarOffer } from './similar-dialog'

export type EntryFormProps = {
  refs: LedgerRefs
  target: EditTarget | null
  initial: EntryFormValues
  requestScope: (request: ScopeRequest) => Promise<EditScope | null>
  offerUndo: (result: ActionResult, message: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Layers that must stack over the dialog (the scope question). */
  children?: React.ReactNode
}

/**
 * The single entry form (create / edit an occurrence / edit a whole entry), in
 * the app's create dialog: a centred dialog on larger screens, the sheet with
 * the ✕ / ✓ bar on phones. Closing with unsaved changes asks first.
 */
export function EntryForm({
  refs,
  target: initialTarget,
  initial,
  requestScope,
  offerUndo,
  open,
  onOpenChange,
  children,
}: EntryFormProps) {
  const onDone = () => onOpenChange(false)
  const [target, setTarget] = useState(initialTarget)
  const [values, setValues] = useState(initial)
  const [entryId, setEntryId] = useState(() => newId())
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [similar, setSimilar] = useState<SimilarOffer | null>(null)
  const [party, setParty] = useState<PartyOffer | null>(null)
  const set = (patch: Partial<EntryFormValues>) => setValues((v) => ({ ...v, ...patch }))

  const usedAccountIds = new Set([target?.entry.accountId, target?.entry.toAccountId])
  const accounts = refs.accounts.filter((a) => !a.archived || usedAccountIds.has(a.id))
  const occurrence = isOccurrenceEdit(target) && target !== null ? target.month : null
  const isTransfer = values.kind === 'transfer'
  /** The bank owns this entry: only description, category, budget group and tags stay editable. */
  const locked = target?.entry.fromBank === true

  /** A category's suggested budget group, unless it was archived since. */
  function activeBudgetGroup(key: string | null | undefined): string {
    return refs.budgetGroups.some((p) => p.key === key && !p.archived) ? (key ?? '') : ''
  }

  function changeKind(kind: EntryKind) {
    const category = refs.categories.find((c) => c.id === values.categoryId)
    set({
      kind,
      // A refund is an expense's; another kind takes its natural direction.
      refund: kind === values.kind ? values.refund : false,
      budgetGroup:
        kind === 'expense'
          ? values.budgetGroup ||
            activeBudgetGroup(category?.defaultBudgetGroup) ||
            defaultBudgetGroupOf(refs.budgetGroups)
          : '',
      toAccountId:
        kind === 'transfer' && values.toAccountId === ''
          ? (accounts.find((a) => a.id !== values.accountId)?.id ?? '')
          : values.toAccountId,
    })
  }

  function changeCategory(categoryId: string) {
    const suggested = activeBudgetGroup(
      refs.categories.find((c) => c.id === categoryId)?.defaultBudgetGroup,
    )
    set({
      categoryId,
      budgetGroup: values.kind === 'expense' && suggested ? suggested : values.budgetGroup,
    })
  }

  /**
   * The scope of an occurrence edit, asked BEFORE the transition starts: state
   * updates inside an async transition only commit when it ends, so a dialog
   * opened from inside it would never show. `undefined` = cancelled.
   */
  async function editScope(fields: EntryFields): Promise<EditScope | null | undefined> {
    if (target === null || occurrence === null) return null
    const patch = occurrencePatchOf(target, fields)
    if (isEmptyPatch(patch)) return null
    const scope = await requestScope({
      kind: 'edit',
      description: describeOccurrenceChange(target, occurrence, patch),
      seriesOnly: patch.parts !== undefined,
    })
    return scope ?? undefined
  }

  async function save() {
    // A bank entry whose name was cleared goes back to the bank's own name.
    const bankName = locked ? (target?.entry.bankDescription ?? '') : ''
    const converted = valuesToFields(
      values.description.trim() === '' && bankName !== ''
        ? { ...values, description: bankName }
        : values,
    )
    if (!converted.ok) {
      setError(converted.error)
      return
    }
    setError(null)
    const scope = await editScope(converted.fields)
    if (scope === undefined) return
    startTransition(async () => {
      const result: ActionResult =
        target === null
          ? await createEntryAction({ id: entryId, fields: converted.fields })
          : await updateEntryAction({
              entryId: target.entry.id,
              month: occurrence,
              scope,
              fields: converted.fields,
            })
      if (!result.ok) {
        setError(result.error)
        return
      }
      offerUndo(result, 'Transação salva.')
      if (target !== null) {
        const byParty = await partyOffer(target.entry, converted.fields)
        if (byParty !== null) return setParty(byParty)
        const offer = await similarOffer(target.entry, converted.fields)
        if (offer !== null) return setSimilar(offer)
      }
      onDone()
    })
  }

  /**
   * After renaming or categorizing a bank entry whose party the bank identified
   * by document: the other entries of that party. Going back to the bank's
   * name is not offered (each entry has its own bank name).
   */
  async function partyOffer(
    before: {
      id: string
      kind: EntryKind
      fromBank: boolean
      description: string
      bankDescription?: string | null
      categoryId: string | null
      budgetGroup: string | null
    },
    fields: EntryFields,
  ): Promise<PartyOffer | null> {
    if (!before.fromBank || before.kind === 'transfer') return null
    const renamed =
      fields.description !== before.description && fields.description !== before.bankDescription
    const recategorized =
      fields.categoryId !== before.categoryId || fields.budgetGroup !== before.budgetGroup
    if (!renamed && !recategorized) return null
    const found = await findSamePartyAction({ entryId: before.id }).catch(() => null)
    if (found === null || !found.ok || !found.data.known) return null
    const offer: PartyOffer = {
      ...found.data,
      kind: before.kind,
      name: renamed ? fields.description : null,
      category: recategorized
        ? { categoryId: fields.categoryId, budgetGroup: fields.budgetGroup }
        : null,
    }
    return partyOfferWorthIt(offer) ? offer : null
  }

  /** After a category/budget group change: the bank entries that look like this one, if any. */
  async function similarOffer(
    before: { id: string; categoryId: string | null; budgetGroup: string | null },
    fields: EntryFields,
  ): Promise<SimilarOffer | null> {
    const changed =
      fields.categoryId !== before.categoryId || fields.budgetGroup !== before.budgetGroup
    if (!changed || (fields.categoryId === null && fields.budgetGroup === null)) return null
    const found = await findSimilarAction({ entryId: before.id }).catch(() => null)
    if (found === null || !found.ok || found.data.candidates.length === 0) return null
    return { ...found.data, categoryId: fields.categoryId, budgetGroup: fields.budgetGroup }
  }

  async function remove(target: EditTarget) {
    const month = deleteMonthOf(target)
    let scope: EditScope = 'all'
    if (month !== null) {
      const chosen = await requestScope({
        kind: 'delete',
        description: `${target.entry.description} em ${monthLabel(month)}`,
      })
      if (chosen === null) return
      scope = chosen
    }
    startTransition(async () => {
      const result = await deleteEntryAction({ entryId: target.entry.id, month, scope })
      if (!result.ok) {
        setError(result.error)
        return
      }
      offerUndo(result, 'Transação excluída.')
      onDone()
    })
  }

  /** The bank reported this entry in the wrong direction (e.g. a Pix refund sent shown as received). */
  function flipSign(target: EditTarget) {
    startTransition(async () => {
      const result = await flipBankSignAction({ entryId: target.entry.id })
      if (!result.ok) {
        setError(result.error)
        return
      }
      offerUndo(result, 'Entrada/saída invertida.')
      onDone()
    })
  }

  function duplicate() {
    setTarget(null)
    setEntryId(newId())
    set({ description: `${values.description} (cópia)` })
  }

  const totalHint = installmentsHint(values)
  const isIncomeCategory =
    values.kind === 'income' &&
    refs.categories.find((c) => c.id === values.categoryId)?.groupName === INCOME_CATEGORY_GROUP

  const dirty = JSON.stringify(values) !== JSON.stringify(initial)
  const counterpartyName = target === null ? null : counterpartyOf(target.entry)
  const counterpartyRole = target === null ? null : counterpartyLabel(target.entry)
  const counterparty =
    counterpartyName === null || counterpartyRole === null
      ? null
      : { name: counterpartyName, label: counterpartyRole }

  return (
    <CreateDialog
      open={open}
      onOpenChange={onOpenChange}
      title={target === null ? 'Nova transação' : 'Editar transação'}
      description={
        locked ? 'Vem do banco: valor, data e conta não podem ser alterados.' : undefined
      }
      submitLabel="Salvar"
      pending={pending}
      dirty={dirty && !pending}
      onSubmit={() => {
        void save()
      }}
      destructiveAction={
        target !== null && !locked
          ? { label: 'Excluir', onSelect: () => void remove(target) }
          : undefined
      }
      className="md:max-h-[90svh] md:max-w-xl md:overflow-y-auto"
    >
      {party !== null && (
        <PartyDialog
          offer={party}
          refs={refs}
          onDone={() => {
            setParty(null)
            onDone()
          }}
        />
      )}
      {similar !== null && (
        <SimilarDialog
          offer={similar}
          refs={refs}
          onDone={() => {
            setSimilar(null)
            onDone()
          }}
        />
      )}

      <DescriptionField
        value={values.description}
        onChange={(description) => set({ description })}
        bankName={locked ? (target?.entry.bankDescription ?? null) : null}
        counterparty={counterparty}
      />

      {target?.landing !== undefined && target.paidOn !== undefined && (
        <PaidField landing={target.landing} paidOn={target.paidOn} today={refs.today} />
      )}

      <fieldset disabled={locked} aria-label="Dados do banco" className="contents">
        <KindToggle value={values.kind} onChange={changeKind} />

        <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <Field>
            <FieldLabel htmlFor="entry-amount">{amountLabel(values)}</FieldLabel>
            <MoneyInput
              id="entry-amount"
              placeholder="0,00"
              value={values.amount}
              onValueChange={(amount) => set({ amount })}
              aria-describedby={totalHint === null ? undefined : 'entry-amount-total'}
            />
            {totalHint !== null && (
              <p id="entry-amount-total" className="text-muted-foreground text-xs">
                {totalHint}
              </p>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="entry-date">Data</FieldLabel>
            <DateField
              id="entry-date"
              value={values.date}
              // Incomplete while typing: keep the last full date.
              onValueChange={(date) => date !== '' && set({ date })}
            />
          </Field>
        </div>

        {values.kind === 'expense' && (
          <RefundCheckbox
            id="entry-refund"
            checked={values.refund}
            onChange={(refund) => set({ refund })}
          />
        )}

        <Field>
          <FieldLabel htmlFor="entry-repeat">Repetição</FieldLabel>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <RepeatField
              id="entry-repeat"
              date={values.date}
              withInstallments
              value={values}
              onChange={(repeat) => set(repeat)}
            />
            {values.recurrence === 'installments' && (
              <div className="flex items-center gap-2">
                <Input
                  id="entry-installments"
                  aria-label="Parcelas"
                  type="number"
                  min={1}
                  inputMode="numeric"
                  className="w-20"
                  value={values.installments}
                  onChange={(e) => set({ installments: e.target.value })}
                />
                <span className="text-muted-foreground text-sm">parcelas</span>
              </div>
            )}
          </div>
          {occurrence !== null && (
            <p className="text-muted-foreground text-xs">
              Editando {monthLabel(occurrence)}. Se mudar valor ou dia, você escolhe o alcance ao
              salvar; mudar o mês move o início da repetição.
            </p>
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <Field>
            <FieldLabel htmlFor="entry-account">{isTransfer ? 'Da conta' : 'Conta'}</FieldLabel>
            <AccountSelect
              id="entry-account"
              banks={refs.banks}
              accounts={accounts}
              value={values.accountId}
              onValueChange={(accountId) => set({ accountId })}
            />
          </Field>
          {isTransfer && (
            <Field>
              <FieldLabel htmlFor="entry-to-account">Para a conta</FieldLabel>
              <AccountSelect
                id="entry-to-account"
                banks={refs.banks}
                accounts={accounts}
                value={values.toAccountId}
                onValueChange={(toAccountId) => set({ toAccountId })}
              />
            </Field>
          )}
        </div>
      </fieldset>

      {!isTransfer && (
        <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <Field>
            <FieldLabel htmlFor="entry-category">Categoria</FieldLabel>
            <CategorySelect
              id="entry-category"
              categories={refs.categories.filter((c) => !c.archived || c.id === values.categoryId)}
              emptyLabel="Sem categoria"
              value={values.categoryId}
              onValueChange={changeCategory}
            />
          </Field>
          {/* Budget groups budget spending only: an income never has one. */}
          {values.kind === 'expense' && (
            <Field>
              <FieldLabel htmlFor="entry-budget-group">Grupo</FieldLabel>
              <BudgetGroupSelect
                id="entry-budget-group"
                emptyLabel="Sem grupo"
                budgetGroups={refs.budgetGroups}
                value={values.budgetGroup}
                onValueChange={(budgetGroup) => set({ budgetGroup })}
              />
            </Field>
          )}
        </div>
      )}

      <TagsField tags={values.tags} suggestions={refs.tags} onChange={(tags) => set({ tags })} />

      {/* Splitting is for income paid in parts (advance + balance); an entry already split keeps it. */}
      {!locked && (isIncomeCategory || values.split) && (
        <PartsEditor
          split={values.split}
          parts={values.parts}
          onChange={(split, parts) => set({ split, parts })}
        />
      )}

      {error !== null && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}

      {target !== null && (
        <Button
          type="button"
          variant="ghost"
          className="justify-self-start"
          onClick={duplicate}
          disabled={pending}
        >
          <Copy aria-hidden />
          Duplicar
        </Button>
      )}
      {target !== null && locked && !isTransfer && (
        <div className="grid justify-items-start gap-1">
          <Button type="button" variant="ghost" onClick={() => flipSign(target)} disabled={pending}>
            <ArrowDownUp aria-hidden />
            Inverter entrada/saída
          </Button>
          <p className="text-muted-foreground text-xs">
            Use se o banco mostrou esta transação no sentido errado. Vale também para as próximas
            sincronizações.
          </p>
        </div>
      )}
      {children}
    </CreateDialog>
  )
}

/**
 * The description. A bank entry shows its bank name as the placeholder: cleared,
 * the entry goes back to it on save.
 */
function DescriptionField({
  value,
  onChange,
  bankName,
  counterparty,
}: {
  value: string
  onChange: (value: string) => void
  bankName: string | null
  counterparty: { name: string; label: string } | null
}) {
  const custom = bankName !== null && value.trim() !== '' && value.trim() !== bankName
  return (
    <Field>
      <FieldLabel htmlFor="entry-description">Descrição</FieldLabel>
      <Input
        id="entry-description"
        autoComplete="off"
        placeholder={bankName ?? 'Mercado, aluguel, salário…'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {custom && (
        <FieldDescription>Apague para voltar ao nome do banco: {bankName}</FieldDescription>
      )}
      {counterparty !== null && (
        <FieldDescription>
          {counterparty.label}:{' '}
          <span className="text-foreground font-medium">{counterparty.name}</span>
        </FieldDescription>
      )}
    </Field>
  )
}
