import 'server-only'

import { chunks, rows, selectAll } from '@/db'
import {
  matchesKey,
  ruleRange,
  similarityKey,
  type CategorizationRule,
  type SimilarResult,
} from '@/features/ledger/core/similar'
import { loadEntryRows } from './ledger.repo'
import type { Scope } from './scope-filter'
import { db, fail, guarded, ok, type WriteResult } from './write-base'

/**
 * "Categorize once, replicate": the user-owned fields (category, budget group) of
 * several entries at once, the bank entries that look like one, and the
 * categorization rules the materialization applies to new bank entries.
 * Every statement is scoped; amounts, dates and accounts are never written,
 * so the bank lock holds for any mix of bank and manual entries.
 */

export type { CategorizationRule, SimilarResult }

const MAX_CANDIDATES = 200

/** `YYYY-MM-DD` of a one-off entry. */
const dateOf = (startMonth: string, day: number) =>
  `${startMonth.slice(0, 8)}${String(day).padStart(2, '0')}`

/**
 * Bank one-off entries of the space with the same {@link similarityKey} as
 * `entryId` (its merchant when the bank gave one, else its description) (itself excluded), newest first. Null when the entry is not the
 * scope's.
 */
export async function findSimilarBankEntries(
  scope: Scope,
  entryId: string,
): Promise<SimilarResult | null> {
  const client = await db(scope)
  const [source] = await loadEntryRows(client, scope, (q) => q.eq('id', entryId))
  if (source === undefined) return null
  const key = similarityKey({ description: source.description, merchantName: source.merchant_name })
  const reference = {
    id: source.id,
    amountCents: source.amount_cents,
    description: source.description,
    merchantName: source.merchant_name,
    by: key.by,
  }
  if (key.key === '') return { reference, candidates: [] }
  const found = await loadEntryRows(client, scope, (q) =>
    q.neq('id', entryId).neq('kind', 'transfer').eq('recurrence', 'none'),
  )
  const candidates = found
    .filter((r) => r.from_bank)
    .sort((a, b) => b.start_month.localeCompare(a.start_month) || b.day - a.day)
    .filter((r) => matchesKey(key, { description: r.description, merchantName: r.merchant_name }))
    .slice(0, MAX_CANDIDATES)
    .map((r) => ({
      id: r.id,
      description: r.description,
      merchantName: r.merchant_name,
      date: dateOf(r.start_month, r.day),
      accountId: r.account_id,
      amountCents: r.amount_cents,
      categoryId: r.category_id,
      budgetGroup: r.budget_group,
    }))
  return { reference, candidates }
}

export type CategorizeInput = {
  entryIds: readonly string[]
  /** Undefined = keep; null = clear. */
  categoryId?: string | null
  budgetGroup?: string | null
  ruleFromEntryId?: string
}

/**
 * Sets category and/or budget group on the scope's `entryIds` (transfers never get
 * either, incomes never a budget group). With `ruleFromEntryId`, also records a rule:
 * that entry's `similarityKey` (merchant, else description), the range of the absolute amounts of
 * it and of the entries, its category and budget group as given. One
 * transaction (`categorize_entries`), which also refuses an archived or
 * foreign category/budget group (`invalid_reference`) and an entry that is
 * not the space's (`not_found`).
 */
export function categorizeEntries(scope: Scope, input: CategorizeInput): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const ids = [...new Set(input.entryIds)]
    const rule = await ruleFor(scope, input, ids)
    if (rule === 'not_found') return fail('not_found')
    const { error } = await client.rpc('categorize_entries', {
      p_space_id: scope.spaceId,
      p_entry_ids: ids,
      p_set_category: input.categoryId !== undefined,
      p_set_budget_group: input.budgetGroup !== undefined,
      ...(input.categoryId ? { p_category_id: input.categoryId } : {}),
      ...(input.budgetGroup ? { p_budget_group: input.budgetGroup } : {}),
      ...(rule === null ? {} : { p_rule: rule }),
    })
    if (error) throw error
    return ok
  })
}

type RuleRow = {
  merchant_key: string | null
  pattern: string | null
  min_cents: number
  max_cents: number
}

/**
 * The rule `input.ruleFromEntryId` records, computed from that entry and the
 * amounts of `ids`; null when there is none to record (no source, an empty
 * key, or neither category nor budget group set).
 */
async function ruleFor(
  scope: Scope,
  input: CategorizeInput,
  ids: readonly string[],
): Promise<RuleRow | null | 'not_found'> {
  if (input.ruleFromEntryId === undefined) return null
  const client = await db(scope)
  const sourceId = input.ruleFromEntryId
  const [source] = await loadEntryRows(client, scope, (q) => q.eq('id', sourceId))
  if (source === undefined) return 'not_found'
  const { by, key } = similarityKey({
    description: source.description,
    merchantName: source.merchant_name,
  })
  const value = key.slice(0, 200)
  if (value === '' || ((input.categoryId ?? null) === null && (input.budgetGroup ?? null) === null))
    return null
  const amounts: number[] = []
  for (const part of chunks(ids)) {
    const found = rows(
      await client
        .from('entries')
        .select('amount_cents')
        .eq('space_id', scope.spaceId)
        .in('id', part),
    )
    amounts.push(...found.map((e) => e.amount_cents))
  }
  const range = ruleRange([source.amount_cents, ...amounts])
  return {
    merchant_key: by === 'merchant' ? value : null,
    pattern: by === 'merchant' ? null : value,
    min_cents: range.minCents,
    max_cents: range.maxCents,
  }
}

/** The space's rules, newest first, with the names of their category and budget group. */
export async function listRules(scope: Scope): Promise<CategorizationRule[]> {
  const client = await db(scope)
  const [rules, categories, budgetGroups] = await Promise.all([
    selectAll((from, to) =>
      client
        .from('categorization_rules')
        .select('*')
        .eq('space_id', scope.spaceId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to),
    ),
    selectAll((from, to) =>
      client
        .from('categories')
        .select('id, name')
        .eq('space_id', scope.spaceId)
        .order('id')
        .range(from, to),
    ),
    client.from('budget_groups').select('key, name').eq('space_id', scope.spaceId),
  ])
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))
  const budgetGroupName = new Map(rows(budgetGroups).map((g) => [g.key, g.name]))
  return rules.map((rule) => ({
    id: rule.id,
    pattern: rule.pattern,
    merchantKey: rule.merchant_key,
    minCents: rule.min_cents,
    maxCents: rule.max_cents,
    categoryId: rule.category_id,
    categoryName: rule.category_id === null ? null : (categoryName.get(rule.category_id) ?? null),
    budgetGroup: rule.budget_group,
    budgetGroupName:
      rule.budget_group === null ? null : (budgetGroupName.get(rule.budget_group) ?? null),
  }))
}

/** Emoji of a main category: set on every category of the group; null clears it. */
export async function setCategoryGroupEmoji(
  scope: Scope,
  groupName: string,
  emoji: string | null,
): Promise<WriteResult> {
  const client = await db(scope)
  const changed = rows(
    await client
      .from('categories')
      .update({ emoji })
      .eq('space_id', scope.spaceId)
      .eq('group_name', groupName)
      .select('id'),
  )
  return changed.length === 0 ? fail('not_found') : ok
}

export async function deleteRule(scope: Scope, id: string): Promise<WriteResult> {
  const client = await db(scope)
  const removed = rows(
    await client
      .from('categorization_rules')
      .delete()
      .eq('space_id', scope.spaceId)
      .eq('id', id)
      .select('id'),
  )
  return removed.length === 0 ? fail('not_found') : ok
}
