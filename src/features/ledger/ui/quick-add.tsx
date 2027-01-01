'use client'

import { createEntryAction } from '@/features/ledger/adapters/actions/entries'
import { newEntryValues, NO_REPEAT, valuesToFields } from '@/features/ledger/core/entry-form'
import { dayLongLabel } from '@/features/ledger/core/format'
import type { EntryKind } from '@/features/ledger/core/types'
import { newId } from '@/lib/uuid'
import { Button, Field, FieldLabel, GroupedList, Input } from '@cbrl/design'
import { X } from 'lucide-react'
import { useState, useTransition } from 'react'
import { KindToggle, RefundSwitch } from './entry-fields'
import { newEntryDefaults, useLedgerUi } from './ledger-shell'
import { MoneyInput } from './money-input'
import { NewPaidField, paidByDefault } from './paid-controls'
import type { RepeatValue } from './repeat-field'
import { RepeatSwitch } from './repeat-switches'
import { AccountSelect } from './selects'

const QUICK_KINDS: readonly EntryKind[] = ['income', 'expense']
const quickKind = (kind: EntryKind | undefined) => (kind === 'income' ? kind : 'expense')

/**
 * Quick add on a calendar day, with the labelled fields of the transaction
 * dialog: description, Entrada/Saída, amount and repetition, account.
 * "Mais opções" carries what was typed to the full dialog (category,
 * budget group, tags, transfer).
 */
export function QuickAddForm({ date, onDone }: { date: string; onDone: () => void }) {
  const { refs, openNew, offerUndo } = useLedgerUi()
  const [kind, setKind] = useState<EntryKind>(() => quickKind(newEntryDefaults(refs).kind))
  const [amount, setAmount] = useState('')
  const [refund, setRefund] = useState(false)
  const [description, setDescription] = useState('')
  const [repeat, setRepeat] = useState<RepeatValue>(NO_REPEAT)
  const [accountId, setAccountId] = useState(() => newEntryDefaults(refs).accountId)
  const [paid, setPaid] = useState(() => paidByDefault(date, refs.today))
  const [entryId] = useState(() => newId())
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const accounts = refs.accounts.filter((a) => !a.archived)

  const typed = {
    kind,
    amount,
    refund: kind === 'expense' && refund,
    description,
    accountId,
    ...repeat,
  }

  function save() {
    const converted = valuesToFields({
      ...newEntryValues({
        date,
        accountId,
        kind,
      }),
      ...typed,
    })
    if (!converted.ok) {
      setError(converted.error)
      return
    }
    setError(null)
    startTransition(async () => {
      const result = await createEntryAction({
        id: entryId,
        fields: converted.fields,
        paid: date <= refs.today && paid,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      offerUndo(result, 'Transação salva.')
      onDone()
    })
  }

  function moreOptions() {
    onDone()
    openNew({ date, values: typed })
  }

  return (
    <form
      aria-label="Criar transação"
      className="grid grid-cols-[minmax(0,1fr)] gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium first-letter:uppercase">{dayLongLabel(date)}</h2>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Fechar" onClick={onDone}>
          <X />
        </Button>
      </div>
      <Field>
        <FieldLabel htmlFor="quick-description">Descrição</FieldLabel>
        <Input
          id="quick-description"
          autoComplete="off"
          placeholder="Mercado, aluguel, salário…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <KindToggle kinds={QUICK_KINDS} value={kind} onChange={setKind} />
      <Field>
        <FieldLabel htmlFor="quick-amount">Valor</FieldLabel>
        <MoneyInput id="quick-amount" value={amount} onValueChange={setAmount} />
      </Field>
      <Field>
        <FieldLabel htmlFor="quick-account">Conta</FieldLabel>
        <AccountSelect
          id="quick-account"
          banks={refs.banks}
          accounts={accounts}
          value={accountId}
          onValueChange={setAccountId}
        />
      </Field>
      <GroupedList aria-label="Pagamento e repetição" className="[&>ul]:border">
        {kind === 'expense' && (
          <RefundSwitch id="quick-refund" checked={refund} onChange={setRefund} />
        )}
        <NewPaidField
          id="quick-paid"
          values={{ date, kind, refund: typed.refund, accountId, toAccountId: '' }}
          checked={paid}
          onChange={setPaid}
        />
        <RepeatSwitch
          id="quick-repeat"
          date={date}
          value={repeat}
          onChange={setRepeat}
          context={{ today: refs.today, series: null, ended: null }}
        />
      </GroupedList>
      {error !== null && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={moreOptions}>
          Mais opções
        </Button>
        <Button type="submit" pending={pending}>
          Salvar
        </Button>
      </div>
    </form>
  )
}
