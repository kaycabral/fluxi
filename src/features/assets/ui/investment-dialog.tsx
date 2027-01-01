'use client'

import { setInvestmentGoalAction } from '@/features/assets/adapters/actions/assets'
import { yieldOf, type Investment } from '@/features/assets/core/assets'
import type { Goal } from '@/features/goals/core/goals'
import { dueDateLabel } from '@/features/ledger/core/format'
import { useAction } from '@/features/ledger/ui/budget/shared'
import { Money } from '@/features/ledger/ui/money'
import { OptionSelect } from '@/features/ledger/ui/selects'
import { CreateDialog, Field, FieldDescription, FieldLabel } from '@cbrl/design'
import { useState, type ReactNode } from 'react'
import { InvestmentMoves } from './investment-moves'
import { rateLabel, yieldLabel } from './labels'

/** An investment in full, and the goal it is for: its balance is then the goal's. */
export function InvestmentDialog({
  investment,
  goals,
  today,
  onClose,
}: {
  investment: Investment
  goals: readonly Goal[]
  today: string
  onClose: () => void
}) {
  const [goalId, setGoalId] = useState(investment.goalId ?? '')
  const [pending, run] = useAction()
  const day = (date: string | null) => (date === null ? null : dueDateLabel(date, today))
  const facts: [string, ReactNode][] = [
    ['Valor hoje', <Money key="balance" cents={investment.balanceCents} />],
    ['Investido', <Money key="invested" cents={investment.investedCents} />],
    ['Rendimento', yieldLabel(yieldOf(investment))],
    ['Taxa', rateLabel(investment)],
    ['Desde', day(investment.firstOn)],
    ['Resgate a partir de', day(investment.liquidOn)],
    ['Vencimento', day(investment.dueOn)],
    ['Valor informado pelo banco em', day(investment.lastOn)],
  ]
  return (
    <CreateDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={investment.name}
      description={investment.institution}
      submitLabel="Salvar"
      pending={pending}
      dirty={goalId !== (investment.goalId ?? '') && !pending}
      onSubmit={() =>
        run(
          () =>
            setInvestmentGoalAction({
              investmentId: investment.id,
              goalId: goalId === '' ? null : goalId,
            }),
          'Investimento salvo.',
          onClose,
        )
      }
    >
      <dl className="grid gap-2 text-sm">
        {facts
          .filter(([, value]) => value !== null)
          .map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium tabular-nums">{value}</dd>
            </div>
          ))}
      </dl>
      <InvestmentMoves moves={investment.moves} today={today} onOpen={onClose} />
      <Field>
        <FieldLabel htmlFor="investment-goal">Objetivo</FieldLabel>
        <OptionSelect
          id="investment-goal"
          value={goalId}
          onValueChange={setGoalId}
          options={[['', 'Nenhum'], ...goals.map((g) => [g.id, g.name] as const)]}
        />
        <FieldDescription>
          O valor deste investimento passa a ser o saldo do objetivo.
        </FieldDescription>
      </Field>
    </CreateDialog>
  )
}
