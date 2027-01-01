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
import {
  deleteMonthOf,
  describeOccurrenceChange,
  endedSeriesOf,
  isEmptyPatch,
  isNewRepetition,
  isOccurrenceEdit,
  NO_REPEAT,
  occurrencePatchOf,
  valuesToFields,
  type EditTarget,
  type EntryFormValues,
} from '@/features/ledger/core/entry-form'
import { monthLabel } from '@/features/ledger/core/format'
import { isRepeating } from '@/features/ledger/core/repeat-change'
import type { EntryFields } from '@/features/ledger/core/schemas'
import type { EditScope } from '@/features/ledger/core/scoped-edit'
import { seriesOf } from '@/features/ledger/core/series'
import { displayName } from '@/features/ledger/core/text-case'
import { type EntryKind } from '@/features/ledger/core/types'
import type { LedgerRefs } from '@/features/ledger/core/view'
import { newId } from '@/lib/uuid'
import { CreateDialog, GroupedList } from '@cbrl/design'
import { useState, useTransition } from 'react'
import { DescriptionField } from './description-field'
import { KindToggle, TagsField } from './entry-fields'
import { AccountRows, ActionRows, ClassificationRows, HeadFields } from './entry-rows'
import { EntrySummary } from './entry-summary'
import { ModeFade } from './form-rows'
import { NewPaidField, paidByDefault, PaidField } from './paid-controls'
import { PartyDialog, partyOfferWorthIt, type PartyOffer } from './party-dialog'
import { RepeatSwitch, SubscriptionSwitch } from './repeat-switches'
import type { ScopeRequest } from './scope-dialog'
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
  /** An existing transaction opens to be read; "Editar" turns what it tells into fields. */
  const [editing, setEditing] = useState(initialTarget === null)
  const [entryId, setEntryId] = useState(() => newId())
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  /** "Já foi pago" of a new entry; null = as its date says. */
  const [paid, setPaid] = useState<boolean | null>(null)
  const [similar, setSimilar] = useState<SimilarOffer | null>(null)
  const [party, setParty] = useState<PartyOffer | null>(null)
  const isPaid = paid ?? paidByDefault(values.date, refs.today)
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
          ? values.budgetGroup || activeBudgetGroup(category?.defaultBudgetGroup)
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
    if (isNewRepetition(target, values, refs.today)) return null
    const patch = occurrencePatchOf(target, fields)
    if (isEmptyPatch(patch)) return null
    const scope = await requestScope({
      kind: 'edit',
      description: describeOccurrenceChange(target, occurrence, patch),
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
          ? await createEntryAction({
              id: entryId,
              fields: converted.fields,
              paid: values.date <= refs.today && isPaid,
            })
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
        description: `${displayName(target.entry.description)} em ${monthLabel(month)}`,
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

  /** ✕ while editing: back to reading it as it was, as in Apple's Calendar. */
  function stopEditing() {
    setValues(initial)
    setError(null)
    setEditing(false)
  }

  function duplicate() {
    setTarget(null)
    setEditing(true)
    setEntryId(newId())
    set({
      description: `${values.description} (cópia)`,
      // The bank's belongs to a series; its copy is not one more of them.
      ...(locked ? { ...NO_REPEAT, subscription: false } : {}),
    })
  }

  const series = target === null ? null : seriesOf(target.entry, refs.series)
  const ended = target === null ? null : endedSeriesOf(target.entry, series, refs.today)

  const color = { kind: values.kind, budgetGroup: values.budgetGroup || null }
  const dirty = JSON.stringify(values) !== JSON.stringify(initial)

  const description = (
    <DescriptionField
      value={values.description}
      onChange={(description) => set({ description })}
      bankName={locked ? (target?.entry.bankDescription ?? null) : null}
    />
  )

  return (
    <CreateDialog
      open={open}
      onOpenChange={onOpenChange}
      {...headingOf(target, editing)}
      submitLabel="Salvar"
      // Something changed while reading (the category): the submit is back.
      reading={editing || dirty ? undefined : { onEdit: () => setEditing(true) }}
      // Nothing changed, nothing to save.
      canSubmit={target === null || dirty}
      onCancel={editing && target !== null ? stopEditing : undefined}
      pending={pending}
      dirty={dirty && !pending}
      onSubmit={() => {
        void save()
      }}
      destructiveAction={
        // What the bank reported is not the user's to delete.
        target === null || locked
          ? undefined
          : {
              label: 'Excluir',
              phoneLabel: 'Excluir transação',
              onSelect: () => void remove(target),
            }
      }
      className="md:max-h-[90svh] md:max-w-lg md:overflow-y-auto md:[&_[data-slot=grouped-list]>ul]:border"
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

      {target !== null && (locked || !editing) && (
        <EntrySummary
          // Keyed by mode: reading and editing cross-fade in the same sheet.
          key={String(editing)}
          target={{ ...target, entry: { ...target.entry, ...color } }}
          date={values.date}
          refs={refs}
          title={
            editing ? (
              description
            ) : (
              <h3 className="text-xl leading-snug font-semibold break-words">
                {displayName(values.description || (target.entry.bankDescription ?? ''))}
              </h3>
            )
          }
        />
      )}

      {editing && !locked && (
        <ModeFade animated={target !== null}>
          <HeadFields refs={refs} values={values} set={set}>
            {description}
          </HeadFields>
          <KindToggle value={values.kind} onChange={changeKind} />
          <AccountRows refs={refs} accounts={accounts} values={values} set={set} />
        </ModeFade>
      )}

      {!isTransfer && (
        <ClassificationRows refs={refs} values={values} set={set} onCategory={changeCategory} />
      )}

      <GroupedList aria-label="Pagamento e repetição" className="has-[ul:empty]:hidden">
        {target === null && (
          <NewPaidField id="entry-new-paid" values={values} checked={isPaid} onChange={setPaid} />
        )}
        {target?.landing !== undefined && target.paidOn !== undefined && (
          <PaidField landing={target.landing} paidOn={target.paidOn} today={refs.today} />
        )}
        {!(locked && isTransfer) && (
          <RepeatSwitch
            id="entry-repeat"
            date={values.date}
            value={values}
            onChange={({ recurrence, repeatEvery, monthBy, endMonth }) =>
              set({
                ...{ recurrence, repeatEvery, monthBy, endMonth },
                subscription: values.subscription && isRepeating({ recurrence }),
              })
            }
            context={{ today: refs.today, series, ended }}
          >
            {editing && occurrence !== null && (
              <p className="text-muted-foreground text-xs">
                Editando {monthLabel(occurrence)}. Se mudar valor ou dia, você escolhe o alcance ao
                salvar; mudar o mês move o início da repetição.
              </p>
            )}
          </RepeatSwitch>
        )}
        {values.kind === 'expense' && <SubscriptionSwitch values={values} onChange={set} />}
      </GroupedList>

      <TagsField tags={values.tags} suggestions={refs.tags} onChange={(tags) => set({ tags })} />

      {error !== null && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}

      {target !== null && (
        <ActionRows
          disabled={pending}
          onDuplicate={duplicate}
          onFlip={locked && !isTransfer ? () => flipSign(target) : undefined}
        />
      )}
      {children}
    </CreateDialog>
  )
}

/** The dialog's title and what it says under it. */
function headingOf(target: EditTarget | null, editing: boolean) {
  if (target === null) return { title: 'Nova transação' }
  if (!editing) return { title: 'Transação' }
  const title = 'Editar transação'
  if (target.entry.fromBank) return { title, description: 'Valor, data e conta vêm do banco.' }
  if (target.entry.repeatSource === 'detected') {
    return {
      title,
      description:
        'O Fluxi viu que se repete todo mês. Acompanha o último valor do banco; se excluir, não volta.',
    }
  }
  return { title }
}
