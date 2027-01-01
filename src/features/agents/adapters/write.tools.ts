import {
  centsOf,
  pick,
  pickAccount,
  pickCategory,
  presentLanding,
  reais,
  RequestError,
} from '@/features/agents/core/present'
import { entries } from '@/features/ledger/adapters/entries.use-cases'
import { loadPayments } from '@/features/ledger/adapters/payments.write'
import type { Scope } from '@/features/ledger/adapters/scope-filter'
import type { Caller } from '@/features/ledger/adapters/use-case'
import { loadRefs } from '@/features/ledger/adapters/views'
import { db, loadSeries } from '@/features/ledger/adapters/write-base'
import {
  editEntryValues,
  newEntryValues,
  valuesToFields,
  type EntryFormValues,
} from '@/features/ledger/core/entry-form'
import { centsToInput } from '@/features/ledger/core/format'
import { isoDate, type Month } from '@/features/ledger/core/month'
import { amountFor, dayFor, landingsIn } from '@/features/ledger/core/occurrence'
import {
  editScopeSchema,
  idSchema,
  isoDaySchema,
  monthSchema,
} from '@/features/ledger/core/schemas'
import { seriesOf } from '@/features/ledger/core/series'
import { ledgerOf, type LedgerRefs } from '@/features/ledger/core/view'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { accepted, callerIn, read, spaceInput, succeeded, tool } from './tool'

/**
 * What an agent may change, when its person lets it: the use cases behind the
 * app's own screens, through the same form rules. Each change can be undone.
 */

const UNDO = 'Devolve "undo", que desfaz a mudança com undo_change por alguns minutos.'

const fieldsInput = {
  type: z.enum(['expense', 'income', 'transfer']),
  amount: z.number().positive().describe('Valor em reais, sem sinal: o tipo diz a direção.'),
  description: z.string().min(1).max(120),
  date: isoDaySchema.describe('YYYY-MM-DD.'),
  account: z.string().describe('Nome ou id da conta (numa transferência, a de origem).'),
  to_account: z.string().describe('Só em transferência: nome ou id da conta de destino.'),
  category: z.string().nullable().describe('Nome ou id da categoria; null = sem categoria.'),
  budget_group: z
    .string()
    .nullable()
    .describe('Nome do grupo do orçamento (só saída). Sem ele, o que a categoria sugere.'),
  tags: z.array(z.string()),
  refund: z.boolean().describe('Estorno ou reembolso: contra a direção do tipo.'),
  repeats: z.enum(['no', 'monthly', 'yearly']),
  repeats_until: monthSchema.nullable().describe('Último mês, YYYY-MM; null = sem fim.'),
  subscription: z.boolean().describe('Saída que se repete e dá para cancelar.'),
}

type Given = Partial<z.output<z.ZodObject<typeof fieldsInput>>>

const accountOf = (wanted: string, refs: LedgerRefs) =>
  pickAccount(
    refs.accounts.filter((a) => !a.archived),
    wanted,
    refs,
  ).id

const groupOf = (wanted: string, refs: LedgerRefs) =>
  pick(
    refs.budgetGroups.filter((g) => !g.archived).map((g) => ({ id: g.key, name: g.name })),
    wanted,
    { what: 'Grupo', nameOf: (g) => g.name },
  ).id

/** The category and, unless one was named or is already there, the budget group it suggests. */
function classified(
  given: Given,
  before: EntryFormValues,
  refs: LedgerRefs,
): Pick<EntryFormValues, 'categoryId' | 'budgetGroup'> {
  const active = refs.categories.filter((c) => !c.archived)
  const chosen =
    given.category === undefined || given.category === null
      ? null
      : pickCategory(active, given.category)
  const categoryId = given.category === undefined ? before.categoryId : (chosen?.id ?? '')
  if (given.budget_group !== undefined) {
    return {
      categoryId,
      budgetGroup: given.budget_group === null ? '' : groupOf(given.budget_group, refs),
    }
  }
  const suggested = refs.budgetGroups.find(
    (g) => g.key === chosen?.defaultBudgetGroup && !g.archived,
  )
  return { categoryId, budgetGroup: before.budgetGroup || (suggested?.key ?? '') }
}

/** The form as it was, with what was given changed in it. */
function filled(before: EntryFormValues, given: Given, refs: LedgerRefs): EntryFormValues {
  const values: EntryFormValues = {
    ...before,
    kind: given.type ?? before.kind,
    amount: given.amount === undefined ? before.amount : centsToInput(centsOf(given.amount)),
    refund: given.refund ?? before.refund,
    description: given.description ?? before.description,
    date: given.date ?? before.date,
    accountId: given.account === undefined ? before.accountId : accountOf(given.account, refs),
    toAccountId:
      given.to_account === undefined ? before.toAccountId : accountOf(given.to_account, refs),
    tags: given.tags ?? before.tags,
    endMonth: given.repeats_until === undefined ? before.endMonth : (given.repeats_until ?? ''),
    subscription: given.subscription ?? before.subscription,
    ...classified(given, before, refs),
  }
  if (given.repeats === undefined) return values
  const recurrence = given.repeats === 'no' ? 'none' : given.repeats
  return recurrence === before.recurrence
    ? values
    : { ...values, recurrence, repeatEvery: 1, monthBy: 'day' }
}

function fieldsOf(values: EntryFormValues) {
  const result = valuesToFields(values)
  if (!result.ok) throw new RequestError(result.error)
  return result.fields
}

const {
  to_account: toAccountInput,
  category: categoryInput,
  budget_group: groupInput,
  ...always
} = fieldsInput

const SAVED =
  'Devolve "transaction", como ficou (null = não está mais nesse mês ou não deu para reler; a mudança foi feita): confira a conta e a categoria.'

/**
 * The transaction as it was left, for the agent to check what its names became.
 * The write is done by now: failing to show it must not look like it failed, or
 * the agent would write it again.
 */
async function saved({ scope, today }: Caller, id: string, month: Month) {
  try {
    const client = await db(scope)
    // Read again: the write may have made the series it belongs to.
    const [refs, series, payments] = await Promise.all([
      loadRefs(scope, today).then(read),
      loadSeries(client, scope, id),
      loadPayments(client, scope, id),
    ])
    if (series === null) return null
    const { entry, overrides } = series
    const [landing] = landingsIn(entry, overrides, month)
    if (landing === undefined) return null
    const { connectedAccountIds } = refs
    const found = { entries: [entry], overrides: [...overrides], payments, connectedAccountIds }
    return presentLanding(landing, ledgerOf(found, refs, today), refs.series)
  } catch {
    return null
  }
}

const create = tool({
  name: 'create_transaction',
  title: 'Criar transação',
  description: `Cria uma transação à mão. Numa conta conectada ao banco, o que já aconteceu chega sozinho: crie lá só o que ainda vai acontecer. ${SAVED} ${UNDO}`,
  access: 'write',
  input: z.strictObject({
    space: spaceInput,
    ...always,
    to_account: toAccountInput.optional(),
    category: categoryInput.optional(),
    budget_group: groupInput.optional(),
    tags: always.tags.default([]),
    refund: always.refund.default(false),
    repeats: always.repeats.default('no'),
    repeats_until: always.repeats_until.optional(),
    subscription: always.subscription.default(false),
    paid: z.boolean().optional().describe('Já foi pago? Sem isso, sim se a data já passou.'),
  }),
  async run(context, { space, paid, ...given }) {
    const caller = await callerIn(context, space)
    const refs = read(await loadRefs(caller.scope, caller.today))
    const blank = newEntryValues({ date: given.date, accountId: '' })
    const fields = fieldsOf(filled(blank, given, refs))
    const connected = refs.connectedAccountIds.includes(fields.accountId)
    const id = randomUUID()
    const result = await entries.create(caller, {
      id,
      fields,
      paid: !connected && (paid ?? given.date < caller.today),
    })
    const { undo } = accepted(result)
    return {
      created: id,
      occurrence: fields.startMonth,
      transaction: await saved(caller, id, fields.startMonth),
      undo,
    }
  },
})

const target = {
  space: spaceInput,
  id: idSchema.describe('O "id" da transação, como list_transactions devolve.'),
  occurrence: monthSchema
    .optional()
    .describe('O "occurrence" dela (YYYY-MM). Obrigatório no que se repete.'),
}

const applyTo = editScopeSchema.describe(
  'No que se repete: "one" só essa, "future" dela em diante, "all" todas.',
)

/** The transaction `id` of the space, as its edit form would open. */
async function opened(scope: Scope, id: string, occurrence: string | undefined) {
  const loaded = await loadSeries(await db(scope), scope, id)
  if (loaded === null) throw new RequestError('Transação não encontrada neste espaço.')
  const { entry, overrides } = loaded
  const repeats = entry.recurrence !== 'none'
  if (repeats && occurrence === undefined) {
    throw new RequestError('Ela se repete: informe "occurrence" para dizer qual.')
  }
  return { entry, overrides, month: repeats ? (occurrence ?? null) : null }
}

const update = tool({
  name: 'update_transaction',
  title: 'Editar transação',
  description: `Muda só os campos informados. No que se repete, "apply_to" vale para valor e dia; os outros campos mudam na série toda. De uma transação do banco só mudam descrição, categoria, grupo e tags. "future" pode criar outra série: siga com o id de "updated". ${SAVED} ${UNDO}`,
  access: 'write',
  input: z.strictObject({
    ...target,
    apply_to: applyTo.default('one'),
    ...z.object(fieldsInput).partial().shape,
  }),
  async run(context, { space, id, occurrence, apply_to: scope, ...given }) {
    const caller = await callerIn(context, space)
    const refs = read(await loadRefs(caller.scope, caller.today))
    const edited = await opened(caller.scope, id, occurrence)
    const before = editEntryValues(edited, {
      series: seriesOf(edited.entry, refs.series),
      today: caller.today,
    })
    const fields = fieldsOf(filled(before, given, refs))
    const result = await entries.update(caller, {
      entryId: id,
      month: edited.month,
      scope: edited.month === null ? null : scope,
      fields,
    })
    const { undo = null, split = id } = succeeded(result)
    return {
      updated: split,
      transaction: await saved(caller, split, fields.startMonth),
      undo,
    }
  },
})

const remove = tool({
  name: 'delete_transaction',
  title: 'Excluir transação',
  description: `Exclui uma transação lançada à mão. Sem "confirm", só mostra o que seria excluído: mostre à pessoa e só confirme com o sim dela. ${UNDO}`,
  access: 'write',
  destructive: true,
  input: z.strictObject({
    ...target,
    apply_to: applyTo.default('one'),
    confirm: z.boolean().default(false),
  }),
  async run(context, { space, id, occurrence, apply_to: scope, confirm }) {
    const caller = await callerIn(context, space)
    const { entry, overrides, month } = await opened(caller.scope, id, occurrence)
    if (!confirm) {
      const at = month ?? entry.startMonth
      return {
        deleted: false,
        needs_confirmation: 'Mostre à pessoa e chame de novo com confirm: true.',
        would_delete: {
          description: entry.description,
          date: isoDate(at, dayFor(entry, overrides, at)),
          amount: reais(amountFor(entry, overrides, at)),
          apply_to: month === null ? 'all' : scope,
        },
      }
    }
    const result = await entries.delete(caller, { entryId: id, month, scope })
    return { deleted: true, ...accepted(result) }
  },
})

const setPaid = tool({
  name: 'set_paid',
  title: 'Marcar como paga',
  description:
    'Marca uma transação como paga ou recebida, ou desmarca. Numa conta conectada, quem diz isso é o banco. Só muda a situação: o saldo já conta a transação na data dela, mesmo paga antes.',
  access: 'write',
  input: z.strictObject({
    space: spaceInput,
    id: target.id,
    occurrence: monthSchema.describe('O "occurrence" dela (YYYY-MM).'),
    paid: z.boolean(),
    paid_on: isoDaySchema.optional().describe('Quando, YYYY-MM-DD. Sem ele, hoje.'),
  }),
  async run(context, { space, id, occurrence, paid, paid_on: paidOn }) {
    const caller = await callerIn(context, space)
    const key = { entryId: id, month: occurrence }
    const result = paid
      ? await entries.markPaid(caller, { ...key, paidOn })
      : await entries.unmarkPaid(caller, key)
    return { paid, ...accepted(result) }
  },
})

const undo = tool({
  name: 'undo_change',
  title: 'Desfazer',
  description: 'Desfaz a mudança que devolveu este "undo".',
  access: 'write',
  input: z.strictObject({ space: spaceInput, undo: z.string() }),
  async run(context, { space, undo: token }) {
    const caller = await callerIn(context, space)
    accepted(await entries.undo(caller, { token }))
    return { undone: true }
  },
})

export const WRITE_TOOLS = [create, update, remove, setPaid, undo]
