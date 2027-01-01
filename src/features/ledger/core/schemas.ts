import { z } from 'zod'
import { uniqueTags } from './tags'
import { GROUP_COLORS } from './types'

/**
 * Write-side validation shared by the forms (client) and the server actions
 * (which re-validate everything; the client is never trusted). Mirrors the
 * database checks so a bad payload is refused with a readable message before
 * it reaches Postgres. Messages are pt-BR because the UI shows them as-is.
 */

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export const monthSchema = z.string().regex(MONTH, 'Mês inválido.')
export const idSchema = z.uuid('Identificador inválido.')
export const budgetGroupKeySchema = z.string().regex(/^[a-z0-9_]{1,40}$/, 'Grupo inválido.')
export const daySchema = z
  .number('Informe o dia.')
  .int('Dia inválido.')
  .min(1, 'Dia inválido.')
  .max(31, 'Dia inválido.')
export const editScopeSchema = z.enum(['one', 'future', 'all'])
export const accountTypeSchema = z.enum(['checking', 'credit', 'benefit', 'investment', 'loan'])

// R$ 1 bilhão: far beyond a household, well inside bigint.
const MAX_CENTS = 100_000_000_000

type Issue = (path: string, message: string) => void

type RefineInput = {
  kind: 'income' | 'expense' | 'transfer'
  accountId: string
  toAccountId: string | null
  categoryId: string | null
  startMonth: string
  recurrence: 'none' | 'monthly' | 'yearly'
  repeatEvery: number
  monthBy: 'day' | 'weekday' | 'last_weekday'
  endMonth: string | null
  subscription?: boolean | undefined
}

function checkTransfer(v: RefineInput, issue: Issue): void {
  if (v.kind !== 'transfer') {
    if (v.toAccountId !== null) issue('toAccountId', 'Só transferências têm conta de destino.')
    return
  }
  if (v.toAccountId === null) issue('toAccountId', 'Escolha a conta de destino.')
  else if (v.toAccountId === v.accountId)
    issue('toAccountId', 'Escolha uma conta diferente da origem.')
  if (v.categoryId !== null) issue('categoryId', 'Transferência não tem categoria.')
}

function checkRecurrence(v: RefineInput, issue: Issue): void {
  const repeats = v.recurrence !== 'none'
  if (v.repeatEvery !== 1 && !repeats)
    issue('repeatEvery', 'Só repetições mensais ou anuais têm intervalo.')
  if (v.monthBy !== 'day' && v.recurrence !== 'monthly') {
    issue('monthBy', 'Só repetições mensais caem num dia da semana.')
  }
  if (v.subscription === true && (!repeats || v.kind !== 'expense')) {
    issue('subscription', 'Só uma saída que se repete é assinatura.')
  }
  if (v.endMonth === null) return
  if (!repeats) {
    issue('endMonth', 'Só repetições mensais ou anuais têm data final.')
  } else if (v.endMonth < v.startMonth) {
    issue('endMonth', 'O fim não pode ser antes do início.')
  }
}

/** Everything the entry form edits, already in domain units (cents, months, bps). */
export const entryFieldsSchema = z
  .object({
    kind: z.enum(['income', 'expense', 'transfer']),
    description: z.string().trim().min(1, 'Informe a descrição.').max(120),
    /** Signed from `accountId`'s point of view: negative = money leaves it. */
    amountCents: z
      .number('Informe o valor.')
      .int()
      .refine((cents) => cents !== 0, 'Informe um valor diferente de zero.')
      .refine((cents) => Math.abs(cents) <= MAX_CENTS, 'Valor alto demais.'),
    accountId: idSchema,
    toAccountId: idSchema.nullable(),
    categoryId: idSchema.nullable(),
    budgetGroup: budgetGroupKeySchema.nullable(),
    tags: z
      .array(z.string().trim().min(1).max(40))
      .max(20, 'No máximo 20 tags.')
      .transform(uniqueTags),
    startMonth: monthSchema,
    day: daySchema,
    recurrence: z.enum(['none', 'monthly', 'yearly']),
    repeatEvery: z
      .number()
      .int()
      .min(1, 'Repita a cada 1 ou mais.')
      .max(99, 'No máximo a cada 99.'),
    monthBy: z.enum(['day', 'weekday', 'last_weekday']),
    endMonth: monthSchema.nullable(),
    /** "Assinatura". Left out (an older screen) = as it is. */
    subscription: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    const issue: Issue = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message })
    checkTransfer(v, issue)
    if (v.kind === 'transfer' && v.amountCents > 0) {
      issue('amountCents', 'Transferência sai da conta de origem (valor negativo).')
    }
    checkRecurrence(v, issue)
    if (v.budgetGroup !== null && v.kind !== 'expense')
      issue('budgetGroup', 'Só saídas vão para um grupo.')
  })

export type EntryFields = z.infer<typeof entryFieldsSchema>

/** Create: the client mints the id, so a double submit is a no-op. */
export const createEntrySchema = z.object({
  id: idSchema,
  fields: entryFieldsSchema,
  /** It already happened: every occurrence up to today is born paid. */
  paid: z.boolean().default(false),
})
export type CreateEntryInput = z.input<typeof createEntrySchema>

/**
 * Update. With `month` (editing one occurrence of a recurring entry) a change
 * of amount/day on that occurrence needs a `scope`; the other fields apply to
 * the whole series. Without `month` the entry is edited as a whole.
 */
export const updateEntrySchema = z.object({
  entryId: idSchema,
  month: monthSchema.nullable(),
  scope: editScopeSchema.nullable(),
  fields: entryFieldsSchema,
})
export type UpdateEntryInput = z.infer<typeof updateEntrySchema>

export const deleteEntrySchema = z.object({
  entryId: idSchema,
  month: monthSchema.nullable(),
  scope: editScopeSchema,
})
export type DeleteEntryInput = z.infer<typeof deleteEntrySchema>

export const changeDaySchema = z.object({
  entryId: idSchema,
  month: monthSchema,
  day: daySchema,
  scope: editScopeSchema.nullable(),
})
export type ChangeDayInput = z.infer<typeof changeDaySchema>

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** `YYYY-MM-DD` of a real calendar day (no 31/02). */
export const isoDaySchema = z
  .string()
  .regex(ISO_DAY, 'Data inválida.')
  // The refine also runs when the regex failed (zod 4), so it must not throw on garbage.
  .refine((day) => {
    const time = Date.parse(`${day}T00:00:00Z`)
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day)
  }, 'Data inválida.')

/** One payable occurrence: the entry and its competence month. */
export const paymentKeySchema = z.object({
  entryId: idSchema,
  month: monthSchema,
})

/** "Pago/recebido": `paidOn` defaults to today (server side) when absent. */
export const markPaidSchema = paymentKeySchema.extend({ paidOn: isoDaySchema.optional() })

/** A name the user types. */
export const nameSchema = z.string().trim().min(1, 'Informe o nome.').max(60, 'Nome longo demais.')

export const createBankSchema = z.object({ id: idSchema, name: nameSchema })
export const updateBankSchema = z.object({ id: idSchema, name: nameSchema })

const centsSchema = z.number().int().min(-MAX_CENTS).max(MAX_CENTS)

export const createAccountSchema = z.object({
  id: idSchema,
  bankId: idSchema,
  name: nameSchema,
  type: accountTypeSchema,
  openingBalanceCents: centsSchema,
})
/**
 * Configurações → "Nova conta": an account in an existing bank, or in a new
 * bank named `newBankName` (created with the id `bankId`).
 */
export const addAccountSchema = createAccountSchema.extend({
  newBankName: nameSchema.nullable(),
})
export const renameAccountSchema = z.object({ id: idSchema, name: nameSchema })
export const deleteAccountSchema = z.object({ id: idSchema })
export const archiveAccountSchema = z.object({ id: idSchema, archived: z.boolean() })

export const updateAccountSchema = z.object({
  id: idSchema,
  name: nameSchema,
  type: accountTypeSchema,
  openingBalanceCents: centsSchema,
  archived: z.boolean(),
})
export type CreateAccountInput = z.infer<typeof createAccountSchema>
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>

/** Budget group targets in basis points of income; together they never exceed 100%. */
export const budgetGroupTargetsSchema = z
  .record(budgetGroupKeySchema, z.number().int().min(0).max(10000))
  .refine((targets) => Object.values(targets).reduce((a, b) => a + b, 0) <= 10000, {
    message: 'A soma dos grupos não pode passar de 100%.',
  })
export type BudgetGroupTargets = z.infer<typeof budgetGroupTargetsSchema>

const budgetGroupNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao grupo.')
  .max(40, 'Nome do grupo muito longo (até 40 letras).')
export const budgetGroupColorSchema = z.enum(GROUP_COLORS)
export const budgetGroupGoalSchema = z.enum(['limit', 'minimum'])

export const createBudgetGroupSchema = z.object({
  name: budgetGroupNameSchema,
  color: budgetGroupColorSchema,
})
export type CreateBudgetGroupInput = z.infer<typeof createBudgetGroupSchema>

/** Only the fields given change; `archived: false` brings an archived budget group back. */
export const updateBudgetGroupSchema = z.object({
  key: budgetGroupKeySchema,
  name: budgetGroupNameSchema.optional(),
  color: budgetGroupColorSchema.optional(),
  goal: budgetGroupGoalSchema.optional(),
  archived: z.literal(false).optional(),
})
export type UpdateBudgetGroupInput = z.infer<typeof updateBudgetGroupSchema>

/** A budget version: create (`id` null) or edit one, with its start month and targets. */
export const budgetVersionSchema = z.object({
  id: idSchema.nullable(),
  startsMonth: monthSchema,
  targets: budgetGroupTargetsSchema,
})
export type BudgetVersionInput = z.infer<typeof budgetVersionSchema>

/** First issue's message, for `{ ok: false, error }` results. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Dados inválidos.'
}

/** "Desfazer": the token the undoable action returned. */
export const undoSchema = z.object({ token: idSchema })

/**
 * Category / budget group on several entries at once (apply to similar).
 * A field left out stays as it is; `null` clears it.
 */
/** The entries a change applies to at once. */
const entryIdsSchema = z
  .array(idSchema)
  .min(1, 'Selecione ao menos uma transação.')
  .max(5000, 'Selecione no máximo 5.000 transações por vez.')

export const categorizeEntriesSchema = z
  .object({
    entryIds: entryIdsSchema,
    categoryId: idSchema.nullable().optional(),
    budgetGroup: budgetGroupKeySchema.nullable().optional(),
    /** "Fazer isso sozinho daqui para frente": a rule from this entry and the checked ones. */
    ruleFromEntryId: idSchema.optional(),
  })
  .refine(
    (v) => v.categoryId !== undefined || v.budgetGroup !== undefined,
    'Escolha categoria ou grupo.',
  )

export const similarEntriesSchema = z.object({ entryId: idSchema })

export const deleteRuleSchema = z.object({ id: idSchema })

/** "Renomear as outras da mesma empresa/pessoa": a name on several entries at once. */
export const renameEntriesSchema = z.object({
  entryIds: z.array(idSchema).min(1, 'Selecione ao menos uma transação.').max(500),
  name: z.string().trim().min(1, 'Informe a descrição.').max(120),
  /** "Usar esse nome nas próximas": remember it for this entry's party. */
  rememberFromEntryId: idSchema.optional(),
})

/** The name of the person of a transaction; empty = the bank's. */
export const namePersonSchema = z.object({
  entryId: idSchema,
  name: z.string().trim().max(120),
})

export const samePartySchema = z.object({ entryId: idSchema })

export const rememberPartyCategorySchema = z.object({
  entryId: idSchema,
  categoryId: idSchema.nullable(),
  budgetGroup: budgetGroupKeySchema.nullable(),
})

export const flipBankSignSchema = z.object({ entryId: idSchema })
