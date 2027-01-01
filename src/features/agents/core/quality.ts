import { z } from 'zod'
import { percentOf } from './present'

/**
 * How well what Fluxi does by itself goes, out of the counts of
 * `operator_quality`: someone correcting it is the sign of a mistake.
 */

const count = z.number().int().nonnegative()

export const qualitySchema = z.object({
  people: count,
  choices_since: z.string().nullable(),
  recurrences: z.object({
    detected: count,
    deleted: count,
    edited: count,
    ended: count,
    marked_by_hand: count,
  }),
  forecasts: z.object({ due: count, came: count }),
  categories: z.object({
    transactions: count,
    without: count,
    automatic: count,
    automatic_changed: count,
  }),
  names: z.object({
    transactions: count,
    renamed: count,
    automatic: count,
    automatic_changed: count,
    nameless: count,
  }),
  income: z.object({
    money_in: count,
    unclassified: count,
    as_income: count,
    own_transfer_as_income: count,
    salary_outside_income: count,
  }),
  balances: z.object({ accounts: count, different: count }),
})
export type QualityCounts = z.infer<typeof qualitySchema>

/** Null = nothing to measure yet, which is not 0%. */
const rate = (part: number, whole: number): number | null =>
  whole === 0 ? null : percentOf(part / whole)

/** Each subject with its rates and, in words, what they say. */
export function presentQuality(counts: QualityCounts) {
  const { recurrences, forecasts, categories, names, income, balances } = counts
  return {
    people_measured: counts.people,
    recurrences: {
      about:
        'Séries que o sync detectou no período. Excluída = provável erro; marcada à mão = ele não viu, ou ainda não tinha visto.',
      ...recurrences,
      deleted_percent: rate(recurrences.deleted, recurrences.detected),
    },
    forecasts: {
      about:
        'Cobranças mensais previstas em contas conectadas, e quantas o banco confirmou (até 15 dias da data).',
      ...forecasts,
      came_percent: rate(forecasts.came, forecasts.due),
    },
    categories: {
      about:
        'Transações do banco. Automática trocada = a regra ou a escolha lembrada errou. Automáticas só contam desde "automatic_since".',
      automatic_since: counts.choices_since,
      ...categories,
      without_percent: rate(categories.without, categories.transactions),
      automatic_changed_percent: rate(categories.automatic_changed, categories.automatic),
    },
    names: {
      about:
        'Automático = o nome que a pessoa deu, repetido nas próximas da mesma parte. Sem nome = só jargão do banco, como "Pix enviado".',
      automatic_since: counts.choices_since,
      ...names,
      nameless_percent: rate(names.nameless, names.transactions),
      automatic_changed_percent: rate(names.automatic_changed, names.automatic),
    },
    income: {
      about:
        'Entradas do banco. Suspeitas: transferência da própria pessoa contada como renda, e salário (segundo o banco) fora dela.',
      ...income,
      unclassified_percent: rate(income.unclassified, income.money_in),
    },
    balances: {
      about: 'Contas conectadas cujo saldo, somado de novo, não bate com o do banco. Deve ser 0.',
      ...balances,
    },
  }
}
