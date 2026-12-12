'use client'

import { createEntryAction } from '@/features/ledger/adapters/actions/entries'
import {
  defaultBudgetGroupOf,
  newEntryValues,
  valuesToFields,
} from '@/features/ledger/core/entry-form'
import { dayLongLabel } from '@/features/ledger/core/format'
import type { EntryKind } from '@/features/ledger/core/types'
import { newId } from '@/lib/uuid'
import { Button, Input, Label } from '@cbrl/design'
import { X } from 'lucide-react'
import { useState, useTransition } from 'react'
import { KindToggle, RefundCheckbox } from './entry-fields'
import { defaultAccountOf, useLedgerUi } from './ledger-shell'
import { MoneyInput } from './money-input'
import { RepeatField, type RepeatValue } from './repeat-field'
import { AccountSelect } from './selects'

const QUICK_KINDS: readonly EntryKind[] = ['income', 'expense']

/**
 * Quick add on a calendar day, with the labelled fields of the transaction
 * dialog: description, Entrada/Saída, amount and repetition, account.
 * "Mais opções" carries what was typed to the full dialog (installments,
 * category, budget group, tags, parts, transfer).
 */
export function QuickAddForm({ date, onDone }: { date: string; onDone: () => void }) {
  const { refs, openNew, offerUndo } = useLedgerUi()
  const [kind, setKind] = useState<EntryKind>('expense')
  const [amount, setAmount] = useState('')
  const [refund, setRefund] = useState(false)
  const [description, setDescription] = useState('')
  const [repeat, setRepeat] = useState<RepeatValue>({
    recurrence: 'none',
    repeatEvery: 1,
    monthBy: 'day',
    endMonth: '',
    installments: '',
  })
  const [accountId, setAccountId] = useState(() => defaultAccountOf(refs))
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
        defaultBudgetGroup: defaultBudgetGroupOf(refs.budgetGroups),
      }),
      ...typed,
    })
    if (!converted.ok) {
      setError(converted.error)
      return
    }
    setError(null)
    startTransition(async () => {
      const result = await createEntryAction({ id: entryId, fields: converted.fields })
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
      <div className="grid gap-1.5">
        <Label htmlFor="quick-description">Descrição</Label>
        <Input
          id="quick-description"
          autoComplete="off"
          placeholder="Mercado, aluguel, salário…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <KindToggle kinds={QUICK_KINDS} value={kind} onChange={setKind} />
      <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
        <div className="grid content-start gap-1.5">
          <Label htmlFor="quick-amount">Valor</Label>
          <MoneyInput id="quick-amount" value={amount} onValueChange={setAmount} />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="quick-repeat">Repetição</Label>
          <RepeatField
            id="quick-repeat"
            className="w-full"
            date={date}
            value={repeat}
            onChange={setRepeat}
          />
        </div>
      </div>
      {kind === 'expense' && (
        <RefundCheckbox id="quick-refund" checked={refund} onChange={setRefund} />
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="quick-account">Conta</Label>
        <AccountSelect
          id="quick-account"
          banks={refs.banks}
          accounts={accounts}
          value={accountId}
          onValueChange={setAccountId}
        />
      </div>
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
