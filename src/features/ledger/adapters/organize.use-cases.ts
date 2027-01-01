import 'server-only'

import { failureResult, type ActionResult } from '@/features/ledger/core/action-result'
import {
  budgetGroupKeySchema,
  budgetVersionSchema,
  categorizeEntriesSchema,
  createBudgetGroupSchema,
  deleteRuleSchema,
  firstIssue,
  idSchema,
  namePersonSchema,
  rememberPartyCategorySchema,
  renameEntriesSchema,
  updateBudgetGroupSchema,
} from '@/features/ledger/core/schemas'
import {
  createBudgetGroup,
  deleteBudgetVersion,
  removeBudgetGroup,
  saveBudgetVersion,
  updateBudgetGroup,
} from './budget.write'
import { categorizeEntries, deleteRule } from './categorize.write'
import { namePerson } from './people.write'
import { rememberPartyCategory, renameEntries } from './rename.write'
import { write, type UseCase } from './use-case'

/** Several transactions at once: what they are called and where they belong. */
export const organize = {
  /** Category and/or budget group (optionally recording a rule). */
  categorize: write(categorizeEntriesSchema, async ({ scope }, input) => {
    const result = await categorizeEntries(scope, input)
    return result.ok ? { ok: true } : result
  }),
  deleteRule: write(deleteRuleSchema, ({ scope }, { id }) => deleteRule(scope, id)),
  /** One name (optionally remembered for the party's next ones). */
  rename: write(renameEntriesSchema, async ({ scope }, input) => {
    const result = await renameEntries(scope, input)
    return result.ok ? { ok: true } : result
  }),
  /** "Dar nome": who the CPF of this entry is, on every transaction with them. */
  namePerson: write(namePersonSchema, ({ scope }, input) => namePerson(scope, input)),
  /** "Usar nas próximas": the category the party's next bank entries are born with. */
  rememberPartyCategory: write(rememberPartyCategorySchema, ({ scope }, input) =>
    rememberPartyCategory(scope, input),
  ),
}

/** `archived: true` when the budget group had history and was archived instead of deleted. */
const removeGroup: UseCase<ActionResult & { archived?: boolean }> = async ({ scope }, input) => {
  const parsed = budgetGroupKeySchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) }
  const result = await removeBudgetGroup(scope, parsed.data)
  if (!result.ok) return failureResult(result.reason)
  return { ok: true, archived: result.outcome === 'archived' }
}

export const budget = {
  createGroup: write(createBudgetGroupSchema, ({ scope }, input) =>
    createBudgetGroup(scope, input),
  ),
  updateGroup: write(updateBudgetGroupSchema, ({ scope }, input) =>
    updateBudgetGroup(scope, input),
  ),
  removeGroup,
  saveVersion: write(budgetVersionSchema, ({ scope }, input) => saveBudgetVersion(scope, input)),
  deleteVersion: write(idSchema, ({ scope }, id) => deleteBudgetVersion(scope, id)),
}
