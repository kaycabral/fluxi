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
  emerald: 'Esmeralda',
  yellow: 'Amarelo',
  blue: 'Azul',
  sky: 'Céu',
  rose: 'Vermelho',
  teal: 'Verde-água',
  lime: 'Lima',
  amber: 'Âmbar',
  indigo: 'Índigo',
  fuchsia: 'Fúcsia',
  slate: 'Cinza',
}

/**
 * Design-system data hue (`data-1` … `data-10`) per budget group color; `null`
 * is the neutral gray. Colors that share a hue map to the same token.
 */
const GROUP_DATA_HUE: Record<BudgetGroupColor, number | null> = {
  blue: 1,
  sky: 1,
  orange: 2,
  emerald: 3,
  rose: 4,
  violet: 5,
  teal: 6,
  yellow: 7,
  amber: 7,
  pink: 8,
  fuchsia: 8,
  indigo: 9,
  lime: 10,
  slate: null,
}

/** CSS color per budget group color (swatch picker). */
export function groupSwatchColor(color: BudgetGroupColor): string {
  const hue = GROUP_DATA_HUE[color]
  return hue === null ? 'var(--muted-foreground)' : `var(--data-${hue})`
}

/** Background class per budget group color (bars, dots). Literal strings so Tailwind sees them. */
export const GROUP_DOT_CLASSES: Record<BudgetGroupColor, string> = {
  blue: 'bg-data-1',
  sky: 'bg-data-1',
  orange: 'bg-data-2',
  emerald: 'bg-data-3',
  rose: 'bg-data-4',
  violet: 'bg-data-5',
  teal: 'bg-data-6',
  yellow: 'bg-data-7',
  amber: 'bg-data-7',
  pink: 'bg-data-8',
  fuchsia: 'bg-data-8',
  indigo: 'bg-data-9',
  lime: 'bg-data-10',
  slate: 'bg-muted-foreground',
}

/** Soft background per budget group color (row and card tints). Literal strings so Tailwind sees them. */
export const GROUP_TINT_CLASSES: Record<BudgetGroupColor, string> = {
  blue: 'bg-data-1/10',
  sky: 'bg-data-1/10',
  orange: 'bg-data-2/10',
  emerald: 'bg-data-3/10',
  rose: 'bg-data-4/10',
  violet: 'bg-data-5/10',
  teal: 'bg-data-6/10',
  yellow: 'bg-data-7/10',
  amber: 'bg-data-7/10',
  pink: 'bg-data-8/10',
  fuchsia: 'bg-data-8/10',
  indigo: 'bg-data-9/10',
  lime: 'bg-data-10/10',
  slate: 'bg-muted-foreground/10',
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

/** Row tint of an entry: its budget group's, or none (income, transfers, no budget group). */
export function budgetGroupTint(
  key: BudgetGroupKey | null,
  budgetGroups: readonly BudgetGroup[],
): string | undefined {
  const budgetGroup = budgetGroupOf(key, budgetGroups)
  return budgetGroup === undefined ? undefined : GROUP_TINT_CLASSES[budgetGroup.color]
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
  installments: 'Parcelado',
}

/** "Recebido" for money in (positive amount, refunds included), "Pago" for money out. */
export function paidLabel(amountCents: number): 'Pago' | 'Recebido' {
  return amountCents > 0 ? 'Recebido' : 'Pago'
}
