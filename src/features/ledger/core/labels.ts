import type {
  AccountType,
  BudgetGroup,
  BudgetGroupColor,
  BudgetGroupGoal,
  BudgetGroupKey,
  EntryKind,
  Recurrence,
} from './types'

/** pt-BR names shown in the UI for the ledger's enums. */

/** pt-BR name of each budget group color (color picker). */
export const GROUP_COLOR_LABELS: Record<BudgetGroupColor, string> = {
  violet: 'Violeta',
  orange: 'Laranja',
  pink: 'Rosa',
  yellow: 'Amarelo',
  teal: 'Verde-água',
  brown: 'Marrom',
  plum: 'Ameixa',
  wine: 'Vinho',
  rose: 'Vermelho',
  indigo: 'Índigo',
}

/** Design-system data hue (`data-1` … `data-13`) per budget group color. */
const GROUP_DATA_HUE: Record<BudgetGroupColor, number> = {
  violet: 5,
  orange: 2,
  pink: 8,
  yellow: 7,
  teal: 6,
  brown: 11,
  plum: 13,
  wine: 12,
  rose: 4,
  indigo: 9,
}

/** CSS color per budget group color (swatch picker). */
export function groupSwatchColor(color: BudgetGroupColor): string {
  return `var(--data-${GROUP_DATA_HUE[color]})`
}

/** Background class per budget group color (bars, dots). Literal strings so Tailwind sees them. */
export const GROUP_DOT_CLASSES: Record<BudgetGroupColor, string> = {
  violet: 'bg-data-5',
  orange: 'bg-data-2',
  pink: 'bg-data-8',
  yellow: 'bg-data-7',
  teal: 'bg-data-6',
  brown: 'bg-data-11',
  plum: 'bg-data-13',
  wine: 'bg-data-12',
  rose: 'bg-data-4',
  indigo: 'bg-data-9',
}

export const GROUP_GOAL_LABELS: Record<BudgetGroupGoal, string> = {
  limit: 'Limite de gasto',
  minimum: 'Meta mínima',
}

/** The budget group behind a key (archived ones included), if the user has it. */
export function budgetGroupOf(
  key: BudgetGroupKey | null,
  budgetGroups: readonly BudgetGroup[],
): BudgetGroup | undefined {
  return key === null ? undefined : budgetGroups.find((p) => p.key === key)
}

/** Name of a budget group key, or `–` when unknown. */
export function budgetGroupName(
  key: BudgetGroupKey | null,
  budgetGroups: readonly BudgetGroup[],
): string {
  return budgetGroupOf(key, budgetGroups)?.name ?? '–'
}

/** Dot/bar class of a budget group key (muted when unknown). */
export function budgetGroupDot(
  key: BudgetGroupKey | null,
  budgetGroups: readonly BudgetGroup[],
): string {
  const budgetGroup = budgetGroupOf(key, budgetGroups)
  return budgetGroup === undefined ? 'bg-muted-foreground/40' : GROUP_DOT_CLASSES[budgetGroup.color]
}

/** The color of an entry (bar, dot): its budget group's, green for income, blue for a transfer. */
export function entryDot(
  entry: { kind: EntryKind; budgetGroup: BudgetGroupKey | null },
  budgetGroups: readonly BudgetGroup[],
): string {
  if (entry.kind === 'income') return 'bg-positive'
  if (entry.kind === 'transfer') return 'bg-info'
  return budgetGroupDot(entry.budgetGroup, budgetGroups)
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Conta corrente',
  credit: 'Cartão de crédito',
  benefit: 'Benefício',
  investment: 'Investimento',
  loan: 'Empréstimo',
}

export const KIND_LABELS: Record<EntryKind, string> = {
  income: 'Entrada',
  expense: 'Saída',
  transfer: 'Transferência',
}

export const KIND_PLURAL_LABELS: Record<EntryKind, string> = {
  income: 'Entradas',
  expense: 'Saídas',
  transfer: 'Transferências',
}

export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  none: 'Não repete',
  monthly: 'Todo mês',
  yearly: 'Todo ano',
}

/** "Recebido" for money in (positive amount, refunds included), "Pago" for money out. */
export function paidLabel(amountCents: number): 'Pago' | 'Recebido' {
  return amountCents > 0 ? 'Recebido' : 'Pago'
}
