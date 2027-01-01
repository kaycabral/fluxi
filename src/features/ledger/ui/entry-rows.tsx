import { type EntryFormValues } from '@/features/ledger/core/entry-form'
import type { Account } from '@/features/ledger/core/types'
import type { LedgerRefs } from '@/features/ledger/core/view'
import { DateField, GroupedList, GroupedListItem } from '@cbrl/design'
import { ArrowDownUp, ArrowRight, Copy, Layers, Tag, Wallet } from 'lucide-react'
import type { ReactNode } from 'react'
import { RefundSwitch } from './entry-fields'
import { EntryHead } from './entry-head'
import { FormRow } from './form-rows'
import { MoneyInput } from './money-input'
import { AccountSelect, BudgetGroupSelect, CategorySelect } from './selects'

type RowsProps = {
  refs: LedgerRefs
  values: EntryFormValues
  set: (patch: Partial<EntryFormValues>) => void
}

/** Name, amount and day of the user's own transaction, beside its color: where reading tells them. */
export function HeadFields({ refs, values, set, children }: RowsProps & { children: ReactNode }) {
  return (
    <EntryHead
      entry={{ kind: values.kind, budgetGroup: values.budgetGroup || null }}
      budgetGroups={refs.budgetGroups}
    >
      <div className="grid min-w-0 flex-1 gap-3">
        {children}
        <GroupedList aria-label="Dados principais">
          <FormRow
            label="Valor"
            htmlFor="entry-amount"
            control={
              <MoneyInput
                id="entry-amount"
                className="max-w-40"
                placeholder="0,00"
                value={values.amount}
                onValueChange={(amount) => set({ amount })}
              />
            }
          />
          <FormRow
            label="Data"
            htmlFor="entry-date"
            control={
              <div className="max-w-40">
                <DateField
                  id="entry-date"
                  value={values.date}
                  // Incomplete while typing: keep the last full date.
                  onValueChange={(date) => date !== '' && set({ date })}
                />
              </div>
            }
          />
        </GroupedList>
      </div>
    </EntryHead>
  )
}

/** Its account(s) and, for an expense, whether the money came back. */
export function AccountRows({
  refs,
  accounts,
  values,
  set,
}: RowsProps & { accounts: readonly Account[] }) {
  const isTransfer = values.kind === 'transfer'
  return (
    <GroupedList aria-label="Movimentação">
      <FormRow
        icon={<Wallet />}
        label={isTransfer ? 'Da conta' : 'Conta'}
        htmlFor="entry-account"
        control={
          <AccountSelect
            id="entry-account"
            variant="plain"
            banks={refs.banks}
            accounts={accounts}
            value={values.accountId}
            onValueChange={(accountId) => set({ accountId })}
          />
        }
      />
      {isTransfer && (
        <FormRow
          icon={<ArrowRight />}
          label="Para a conta"
          htmlFor="entry-to-account"
          control={
            <AccountSelect
              id="entry-to-account"
              variant="plain"
              banks={refs.banks}
              accounts={accounts}
              value={values.toAccountId}
              onValueChange={(toAccountId) => set({ toAccountId })}
            />
          }
        />
      )}
      {values.kind === 'expense' && (
        <RefundSwitch
          id="entry-refund"
          checked={values.refund}
          onChange={(refund) => set({ refund })}
        />
      )}
    </GroupedList>
  )
}

/** Category and budget group: at hand while reading too, the bank's transactions included. */
export function ClassificationRows({
  refs,
  values,
  set,
  onCategory,
}: RowsProps & { onCategory: (categoryId: string) => void }) {
  return (
    <GroupedList aria-label="Classificação">
      <FormRow
        icon={<Tag />}
        label="Categoria"
        htmlFor="entry-category"
        control={
          <CategorySelect
            id="entry-category"
            variant="plain"
            categories={refs.categories.filter((c) => !c.archived || c.id === values.categoryId)}
            emptyLabel="Sem categoria"
            value={values.categoryId}
            onValueChange={onCategory}
          />
        }
      />
      {/* Budget groups budget spending only: an income never has one. */}
      {values.kind === 'expense' && (
        <FormRow
          icon={<Layers />}
          label="Grupo"
          htmlFor="entry-budget-group"
          control={
            <BudgetGroupSelect
              id="entry-budget-group"
              variant="plain"
              emptyLabel="Sem grupo"
              budgetGroups={refs.budgetGroups}
              value={values.budgetGroup}
              onValueChange={(budgetGroup) => set({ budgetGroup })}
            />
          }
        />
      )}
    </GroupedList>
  )
}

/** What can be done with it, at the end, as in Apple's Calendar; an action left out is not offered. */
export function ActionRows({
  disabled,
  onDuplicate,
  onFlip,
}: {
  disabled: boolean
  onDuplicate: () => void
  /** The bank reported it in the wrong direction. */
  onFlip?: () => void
}) {
  return (
    <GroupedList aria-label="Ações">
      <GroupedListItem icon={<Copy />} disabled={disabled} onClick={onDuplicate}>
        Duplicar
      </GroupedListItem>
      {onFlip !== undefined && (
        <GroupedListItem
          icon={<ArrowDownUp />}
          description="Se o banco mostrou no sentido errado"
          disabled={disabled}
          onClick={onFlip}
        >
          Inverter entrada/saída
        </GroupedListItem>
      )}
    </GroupedList>
  )
}
