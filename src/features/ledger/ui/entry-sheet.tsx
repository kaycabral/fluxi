'use client'

import { findSimilarAction } from '@/features/ledger/adapters/actions/categorize'
import {
  createEntryAction,
  deleteEntryAction,
  updateEntryAction,
} from '@/features/ledger/adapters/actions/entries'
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
  newEntryValues,
  occurrencePatchOf,
  valuesToFields,
  type EditTarget,
  type EntryFormValues,
} from '@/features/ledger/core/entry-form'
import { monthLabel } from '@/features/ledger/core/format'
import type { EntryFields } from '@/features/ledger/core/schemas'
import type { EditScope } from '@/features/ledger/core/scoped-edit'
import type { EntryKind } from '@/features/ledger/core/types'
import type { LedgerRefs } from '@/features/ledger/core/view'
import { newId } from '@/lib/uuid'
import {
  Button,
  cn,
  DateField,
  DialogDescription,
  DialogTitle,
  Input,
  Label,
  Typography,
  useIsMobile,
} from '@cbrl/design'
import { Banknote, Copy, Hash, SplitSquareVertical, Tag, Trash2, Wallet, X } from 'lucide-react'
import { useState, useTransition } from 'react'
import { CategoryEmojiPicker } from './category-icon'
import { KindToggle, PartsEditor, RefundCheckbox, TagsField, TitleInput } from './entry-fields'
import { EntrySheetBar } from './entry-sheet-bar'
import { MoneyInput } from './money-input'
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
  onDone: () => void
}

/**
 * The single entry form (create / edit an occurrence / edit a whole entry),
 * laid out like Google Calendar's event page: the description as a big title
 * with Salvar beside it, the date and the repetition under it, then the
 * details card (kind, amount, accounts, category and budget group, tags, parts).
 */
export function EntryForm({
  refs,
  target: initialTarget,
  initial,
  requestScope,
  offerUndo,
  onDone,
}: EntryFormProps) {
  const isMobile = useIsMobile()
  const [target, setTarget] = useState(initialTarget)
  const [values, setValues] = useState(initial)
  const [entryId, setEntryId] = useState(() => newId())
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [similar, setSimilar] = useState<SimilarOffer | null>(null)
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

  const selectedGroup = refs.categories.find((c) => c.id === values.categoryId)?.groupName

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

  async function save(again: boolean) {
    const converted = valuesToFields(values)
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
        const offer = await similarOffer(target.entry, converted.fields)
        if (offer !== null) return setSimilar(offer)
      }
      if (!again) return onDone()
      setValues(
        newEntryValues({
          date: values.date,
          accountId: values.accountId,
          kind: values.kind,
          defaultBudgetGroup: defaultBudgetGroupOf(refs.budgetGroups),
        }),
      )
      setEntryId(newId())
    })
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

  async function remove() {
    if (target === null) return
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

  function duplicate() {
    setTarget(null)
    setEntryId(newId())
    set({ description: `${values.description} (cópia)` })
  }

  const totalHint = installmentsHint(values)
  const isIncomeCategory =
    values.kind === 'income' &&
    refs.categories.find((c) => c.id === values.categoryId)?.groupName === INCOME_CATEGORY_GROUP

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        void save(false)
      }}
    >
      {isMobile ? (
        <EntrySheetBar
          editing={target !== null}
          locked={locked}
          pending={pending}
          onClose={onDone}
          onRemove={() => void remove()}
          onDuplicate={duplicate}
        />
      ) : (
        <>
          <DialogTitle className="sr-only">
            {target === null ? 'Nova transação' : 'Editar transação'}
          </DialogTitle>
          <DialogDescription className="sr-only">Preencha os dados da transação.</DialogDescription>
        </>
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

      <div className="flex items-start gap-2 px-3 pt-3 md:gap-4 md:px-6 md:pt-4">
        {!isMobile && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="mt-1 shrink-0 rounded-full"
            aria-label="Fechar"
            onClick={onDone}
          >
            <X />
          </Button>
        )}
        <div className="grid min-w-0 flex-1 gap-3 md:max-w-2xl">
          <TitleInput
            id="entry-description"
            aria-label="Descrição"
            value={values.description}
            onChange={(e) => set({ description: e.target.value })}
          />
          <fieldset disabled={locked} className="flex flex-wrap items-center gap-2">
            <DateField
              id="entry-date"
              aria-label="Data"
              className="w-40"
              value={values.date}
              // Incomplete while typing: keep the last full date.
              onValueChange={(date) => date !== '' && set({ date })}
            />
            <RepeatField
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
          </fieldset>
          {locked && (
            <p className="text-muted-foreground text-xs" role="note">
              Vem do banco: valor, data e conta não podem ser alterados.
            </p>
          )}
          {target !== null && target.entry.merchantName !== null && (
            <p className="text-muted-foreground text-sm">
              Estabelecimento:{' '}
              <span className="text-foreground font-medium">{target.entry.merchantName}</span>
            </p>
          )}
          {occurrence !== null && (
            <p className="text-muted-foreground text-xs">
              Editando {monthLabel(occurrence)}. Se mudar valor ou dia, você escolhe o alcance ao
              salvar; mudar o mês move o início da repetição.
            </p>
          )}
        </div>
        {/* Phones: these live on the sheet bar. */}
        {!isMobile && (
          <div className="flex shrink-0 items-center gap-1">
            {target !== null && (
              <>
                {!locked && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="rounded-full"
                    aria-label="Excluir"
                    onClick={() => void remove()}
                    disabled={pending}
                  >
                    <Trash2 />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  aria-label="Duplicar"
                  onClick={duplicate}
                  disabled={pending}
                >
                  <Copy />
                </Button>
              </>
            )}
            {target === null && (
              <Button
                type="button"
                variant="ghost"
                className="hidden rounded-full sm:inline-flex"
                onClick={() => void save(true)}
                disabled={pending}
              >
                Salvar e criar outro
              </Button>
            )}
            <Button type="submit" className="rounded-full px-6" pending={pending}>
              Salvar
            </Button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-6">
        <section
          aria-label="Detalhes da transação"
          className="bg-card grid max-w-2xl gap-5 rounded-3xl border p-4 md:ml-14 md:p-6"
        >
          <Typography variant="section" as="h2">
            Detalhes da transação
          </Typography>
          <fieldset disabled={locked} aria-label="Dados do banco" className="contents">
            <KindToggle value={values.kind} onChange={changeKind} />

            <DetailRow icon={Banknote}>
              <div className="grid gap-1.5">
                <Label htmlFor="entry-amount">{amountLabel(values)}</Label>
                <MoneyInput
                  id="entry-amount"
                  placeholder="0,00"
                  value={values.amount}
                  onValueChange={(amount) => set({ amount })}
                  aria-describedby={totalHint === null ? undefined : 'entry-amount-total'}
                />
                {/* The line is always there so the rows below never jump when the hint shows. */}
                <p id="entry-amount-total" className="text-muted-foreground min-h-4 text-xs">
                  {totalHint}
                </p>
                {values.kind === 'expense' && (
                  <RefundCheckbox
                    id="entry-refund"
                    checked={values.refund}
                    onChange={(refund) => set({ refund })}
                  />
                )}
              </div>
            </DetailRow>

            <DetailRow icon={Wallet}>
              <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
                <div className="grid gap-1.5">
                  <Label htmlFor="entry-account">Conta</Label>
                  <AccountSelect
                    id="entry-account"
                    banks={refs.banks}
                    accounts={accounts}
                    value={values.accountId}
                    onValueChange={(accountId) => set({ accountId })}
                  />
                </div>
                {isTransfer && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="entry-to-account">Para a conta</Label>
                    <AccountSelect
                      id="entry-to-account"
                      banks={refs.banks}
                      accounts={accounts}
                      value={values.toAccountId}
                      onValueChange={(toAccountId) => set({ toAccountId })}
                    />
                  </div>
                )}
              </div>
            </DetailRow>
          </fieldset>

          {!isTransfer && (
            <DetailRow icon={Tag}>
              <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
                <div className="grid gap-1.5">
                  <div className="flex h-5 items-center justify-between gap-2">
                    <Label htmlFor="entry-category">Categoria</Label>
                    {selectedGroup !== undefined && (
                      <CategoryEmojiPicker groupName={selectedGroup} categories={refs.categories} />
                    )}
                  </div>
                  <CategorySelect
                    id="entry-category"
                    categories={refs.categories.filter(
                      (c) => !c.archived || c.id === values.categoryId,
                    )}
                    emptyLabel="Sem categoria"
                    value={values.categoryId}
                    onValueChange={changeCategory}
                  />
                </div>
                {/* Budget groups budget spending only: an income never has one. */}
                {values.kind === 'expense' && (
                  <div className="grid gap-1.5">
                    <Label htmlFor="entry-budget-group">Grupo</Label>
                    <BudgetGroupSelect
                      id="entry-budget-group"
                      budgetGroups={refs.budgetGroups}
                      value={values.budgetGroup}
                      onValueChange={(budgetGroup) => set({ budgetGroup })}
                    />
                  </div>
                )}
              </div>
            </DetailRow>
          )}

          <DetailRow icon={Hash}>
            <TagsField
              tags={values.tags}
              suggestions={refs.tags}
              onChange={(tags) => set({ tags })}
            />
          </DetailRow>

          {/* Splitting is for income paid in parts (advance + balance); an entry already split keeps it. */}
          {!locked && (isIncomeCategory || values.split) && (
            <DetailRow icon={SplitSquareVertical} align="box">
              <PartsEditor
                split={values.split}
                parts={values.parts}
                onChange={(split, parts) => set({ split, parts })}
              />
            </DetailRow>
          )}

          {error !== null && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
        </section>
      </div>
    </form>
  )
}

/**
 * A details row led by its icon, centred on the row's first control: under a
 * label (`field`: the label line plus its gap, then an `h-8` control) or on
 * the first line inside a bordered box (`box`: border + `p-3`, then a
 * checkbox line).
 */
function DetailRow({
  icon: Icon,
  align = 'field',
  children,
}: {
  icon: React.ComponentType<{ className?: string }>
  align?: 'field' | 'box'
  children: React.ReactNode
}) {
  return (
    <div className="grid grid-cols-[1.25rem_1fr] items-start gap-x-4">
      <span
        className={cn('flex items-center', align === 'field' ? 'mt-5 h-8' : 'mt-[13px] h-4')}
        aria-hidden
      >
        <Icon className="text-muted-foreground size-5" />
      </span>
      <div className="grid min-w-0 gap-2">{children}</div>
    </div>
  )
}
