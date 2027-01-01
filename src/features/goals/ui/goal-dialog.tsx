'use client'

import type { Investment } from '@/features/assets/core/assets'
import { deleteGoalAction, saveGoalAction } from '@/features/goals/adapters/actions/goals'
import {
  capitalFor,
  EMERGENCY_MONTHS,
  monthsBetween,
  planGoal,
  type Baseline,
  type Goal,
  type GoalKind,
  type GoalPlan,
  type PotSummary,
} from '@/features/goals/core/goals'
import { monthLabel } from '@/features/ledger/core/format'
import { addMonths, type Month } from '@/features/ledger/core/month'
import type { BudgetGroup } from '@/features/ledger/core/types'
import type { LedgerData } from '@/features/ledger/core/view'
import { useAction } from '@/features/ledger/ui/budget/shared'
import { MoneyInput } from '@/features/ledger/ui/money-input'
import { parseBRLInput } from '@cbrl/br/money'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  CreateDialog,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  MonthPicker,
  RadioCard,
  RadioCardGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cbrl/design'
import { useMemo, useState } from 'react'
import { brl, duration, KIND_HINTS, KIND_LABELS, short } from './format'

/** Create or edit a goal; the preview re-plans it as you type. */

const TARGET_LABELS: Record<GoalKind, string> = {
  independence: 'Renda mensal desejada',
  emergency: 'Valor da reserva',
  recurring: 'Quanto custa por ano',
  purchase: 'Quanto custa hoje',
}

function placeholderFor(kind: GoalKind, base: Baseline): string | undefined {
  if (kind === 'independence') return `padrão de vida: ${brl(base.lifestyleCents)}`
  if (kind === 'emergency')
    return `${EMERGENCY_MONTHS} × essencial: ${brl(base.essentialCents * EMERGENCY_MONTHS)}`
  return undefined
}

type Draft = {
  kind: GoalKind
  name: string
  budgetGroup: string
  target: string
  targetMonth: string
  monthly: string
  initial: string
  withdrawalPct: string
  accountId: string
}

const KINDS = ['purchase', 'recurring', 'emergency', 'independence'] as const
const NO_ACCOUNT = 'none'
const cents = (value: string) => parseBRLInput(value) ?? 0
const typed = (c: number | null) => (c === null || c === 0 ? '' : brl(c).replace('R$', '').trim())

function draftOf(
  goal: Goal | null,
  kind: GoalKind,
  groups: readonly BudgetGroup[],
  today: Month,
): Draft {
  return {
    kind: goal?.kind ?? kind,
    name: goal?.name ?? defaultName(kind),
    budgetGroup: goal?.budgetGroup ?? groupFor(kind, groups, ''),
    target: typed(goal?.targetCents ?? null),
    targetMonth: goal?.targetMonth ?? addMonths(today, 12),
    monthly: typed(goal?.monthlyCents ?? null),
    initial: typed(goal?.initialCents ?? null),
    withdrawalPct: String((goal?.withdrawalBps ?? 400) / 100).replace('.', ','),
    accountId: goal?.accountId ?? NO_ACCOUNT,
  }
}

/** Default budget group of a kind: wealth goes to Investimento, planned spending to Metas. */
function groupFor(kind: GoalKind, groups: readonly BudgetGroup[], current: string): string {
  const want = kind === 'emergency' || kind === 'independence' ? 'investment' : 'goals'
  return groups.some((g) => g.key === want && !g.archived) ? want : current
}

export function GoalDialog({
  goal,
  kind,
  groups,
  accounts,
  investments,
  base,
  pots,
  today,
  onClose,
}: {
  goal: Goal | null
  /** Kind a new goal starts as (a suggestion adjusted opens on its kind). */
  kind: GoalKind
  groups: readonly BudgetGroup[]
  accounts: readonly LedgerData['accounts'][number][]
  /** The active ones, of any goal. */
  investments: readonly Investment[]
  base: Baseline
  pots: readonly PotSummary[]
  today: Month
  onClose: () => void
}) {
  const [initial] = useState<Draft>(() => draftOf(goal, kind, groups, today))
  const [draft, setDraft] = useState(initial)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const [pending, run] = useAction()
  const [confirming, setConfirming] = useState(false)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const potGroups = groups.filter(
    (g) => g.goal === 'minimum' && (!g.archived || g.key === draft.budgetGroup),
  )
  const linked = goal === null ? [] : investments.filter((i) => i.goalId === goal.id)
  const dated = draft.kind === 'purchase' || draft.kind === 'recurring'
  const withdrawalBps = Math.round(Number(draft.withdrawalPct.replace(',', '.')) * 100) || 400

  const preview = useMemo(() => {
    const existing = pots.flatMap((p) => p.plans).find((p) => p.goal.id === goal?.id)
    const candidate: Goal = {
      id: goal?.id ?? 'draft',
      name: draft.name,
      kind: draft.kind,
      budgetGroup: draft.budgetGroup,
      targetCents: cents(draft.target) || null,
      targetMonth: dated ? draft.targetMonth : null,
      monthlyCents: cents(draft.monthly),
      initialCents: cents(draft.initial),
      withdrawalBps,
      accountId: draft.accountId === NO_ACCOUNT ? null : draft.accountId,
      startMonth: goal?.startMonth ?? today,
      sort: 0,
    }
    const saved = existing?.savedCents ?? candidate.initialCents
    const pot = pots.find((p) => p.group === draft.budgetGroup)
    const monthly =
      draft.kind === 'independence'
        ? Math.max(
            0,
            (pot?.potCents ?? 0) -
              (pot?.plans
                .filter((p) => p.goal.kind !== 'independence' && p.goal.id !== goal?.id)
                .reduce((s, p) => s + p.monthlyCents, 0) ?? 0),
          )
        : cents(draft.monthly)
    return planGoal(candidate, { saved, monthly }, base, today)
  }, [draft, dated, withdrawalBps, goal, pots, base, today])

  const save = () =>
    run(
      () =>
        saveGoalAction({
          id: goal?.id ?? null,
          name: draft.name,
          kind: draft.kind,
          budgetGroup: draft.budgetGroup,
          targetCents: cents(draft.target) || null,
          targetMonth: dated ? draft.targetMonth : null,
          monthlyCents: draft.kind === 'independence' ? null : cents(draft.monthly),
          initialCents: cents(draft.initial),
          withdrawalBps,
          accountId: draft.accountId === NO_ACCOUNT ? null : draft.accountId,
        }),
      goal === null ? 'Objetivo criado.' : 'Objetivo salvo.',
      onClose,
    )
  const remove = () =>
    goal !== null && run(() => deleteGoalAction(goal.id), 'Objetivo excluído.', onClose)

  const targetLabel = TARGET_LABELS[draft.kind]
  const targetPlaceholder = placeholderFor(draft.kind, base)

  return (
    <>
      <CreateDialog
        open
        onOpenChange={(open) => !open && onClose()}
        title={goal === null ? 'Novo objetivo' : goal.name}
        description="Diga o quê e quando. O quanto guardar vem do seu orçamento."
        submitLabel="Salvar"
        canSubmit={draft.budgetGroup !== '' && (goal === null || dirty)}
        pending={pending}
        onSubmit={save}
        destructiveAction={
          goal === null
            ? undefined
            : {
                label: 'Excluir',
                phoneLabel: 'Excluir objetivo',
                onSelect: () => setConfirming(true),
              }
        }
        className="md:max-h-[90svh] md:max-w-xl md:overflow-y-auto"
      >
        {goal === null && (
          <RadioCardGroup
            className="grid-cols-2"
            aria-label="Tipo"
            value={draft.kind}
            onValueChange={(value) => {
              // Narrow the radio's string back to a kind without a type assertion.
              for (const kind of KINDS) {
                if (kind !== value) continue
                set({
                  kind,
                  budgetGroup: groupFor(kind, groups, draft.budgetGroup),
                  name:
                    draft.name === '' || isKindName(draft.name) ? defaultName(kind) : draft.name,
                })
              }
            }}
          >
            {KINDS.map((kind) => (
              <RadioCard
                key={kind}
                value={kind}
                title={KIND_LABELS[kind]}
                description={KIND_HINTS[kind]}
              />
            ))}
          </RadioCardGroup>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="goal-name">Nome</FieldLabel>
            <Input
              id="goal-name"
              value={draft.name}
              maxLength={60}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="Carro novo"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="goal-group">Sai do grupo</FieldLabel>
            <Select value={draft.budgetGroup} onValueChange={(v) => set({ budgetGroup: v })}>
              <SelectTrigger id="goal-group" className="w-full">
                <SelectValue placeholder="Escolha" />
              </SelectTrigger>
              <SelectContent>
                {potGroups.map((g) => (
                  <SelectItem key={g.key} value={g.key}>
                    {g.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="goal-target">{targetLabel}</FieldLabel>
            <MoneyInput
              id="goal-target"
              value={draft.target}
              onValueChange={(target) => set({ target })}
              placeholder={targetPlaceholder}
            />
          </Field>
          {dated && (
            <Field>
              <FieldLabel htmlFor="goal-month">
                {draft.kind === 'recurring' ? 'Próxima vez' : 'Até quando'}
              </FieldLabel>
              <MonthPicker
                id="goal-month"
                className="w-full"
                value={draft.targetMonth}
                min={addMonths(today, 1)}
                onValueChange={(targetMonth) => set({ targetMonth })}
              />
            </Field>
          )}
          {draft.kind === 'independence' ? (
            <Field>
              <FieldLabel htmlFor="goal-withdrawal">Taxa de retirada (% ao ano)</FieldLabel>
              <Input
                id="goal-withdrawal"
                inputMode="decimal"
                value={draft.withdrawalPct}
                onChange={(e) => set({ withdrawalPct: e.target.value })}
              />
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor="goal-monthly">Fatia por mês</FieldLabel>
              <MoneyInput
                id="goal-monthly"
                value={draft.monthly}
                onValueChange={(monthly) => set({ monthly })}
              />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="goal-initial">Já tenho guardado</FieldLabel>
            <MoneyInput
              id="goal-initial"
              value={draft.initial}
              onValueChange={(initial) => set({ initial })}
              disabled={draft.accountId !== NO_ACCOUNT || linked.length > 0}
            />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor="goal-account">Conta dedicada (opcional)</FieldLabel>
            <Select value={draft.accountId} onValueChange={(v) => set({ accountId: v })}>
              <SelectTrigger id="goal-account" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ACCOUNT}>Nenhuma: saldo pelo que entra no grupo</SelectItem>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {linked.length > 0 && (
              <FieldDescription>
                Investimentos ligados:{' '}
                {linked.map((i) => `${i.name} (${brl(i.balanceCents)})`).join(', ')}
              </FieldDescription>
            )}
          </Field>
        </div>

        <Preview plan={preview} base={base} today={today} />
      </CreateDialog>
      {goal !== null && (
        <AlertDialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir “{goal.name}”?</AlertDialogTitle>
              <AlertDialogDescription>
                O objetivo sai do seu plano. Os lançamentos e o orçamento continuam como estão.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                pending={pending}
                onClick={(e) => {
                  e.preventDefault()
                  remove()
                }}
              >
                Excluir
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  )
}

function defaultName(kind: GoalKind): string {
  return kind === 'purchase' ? '' : KIND_LABELS[kind]
}
function isKindName(name: string): boolean {
  return Object.values(KIND_LABELS).includes(name)
}

function Preview({ plan, base, today }: { plan: GoalPlan; base: Baseline; today: Month }) {
  const { goal } = plan
  if (plan.targetCents <= 0) {
    return <p className="text-muted-foreground text-sm">Informe o valor para ver o plano.</p>
  }
  let title: string
  let detail: string
  if (goal.kind === 'independence') {
    const lean = capitalFor(base.essentialCents, goal.withdrawalBps)
    title = `Juntar ${short(plan.targetCents)}: ${duration(plan.etaMonths)} com ${brl(plan.monthlyCents)}/mês.`
    detail = `Marco no caminho: viver só do essencial (${short(lean)}).`
  } else if (plan.neededCents !== null && plan.due !== null) {
    const months = monthsBetween(today, plan.due)
    title =
      plan.status === 'on_track' || plan.status === 'done'
        ? `Cabe: ${brl(plan.monthlyCents)}/mês chega lá até ${monthLabel(plan.due)}.`
        : `Precisa de ${brl(plan.neededCents)}/mês para ${monthLabel(plan.due)} (${duration(months)}).`
    detail =
      plan.status === 'on_track' || plan.status === 'done'
        ? `Mínimo necessário: ${brl(plan.neededCents)}/mês.`
        : `Com ${brl(plan.monthlyCents)}/mês, chega em ${duration(plan.etaMonths)}.`
  } else {
    title = `Com ${brl(plan.monthlyCents)}/mês, completa em ${duration(plan.etaMonths)}.`
    detail = 'A reserva tem prioridade no grupo até encher; cheia, a fatia vai para os demais.'
  }
  return (
    <div className="bg-muted/60 grid gap-0.5 rounded-lg px-3 py-2.5">
      <span className="font-semibold">{title}</span>
      <span className="text-muted-foreground text-sm">{detail}</span>
    </div>
  )
}
