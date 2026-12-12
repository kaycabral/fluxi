import 'server-only'

import { rows } from '@/db'
import {
  isSameParty,
  partyIdentity,
  type PartyIdentity,
  type SamePartyResult,
} from '@/features/ledger/core/same-party'
import { loadEntryRows } from './ledger.repo'
import type { Scope } from './scope-filter'
import { db, fail, guarded, ok, type WriteResult } from './write-base'

/**
 * "Rename once, for the same party": the bank entries certainly with the same
 * company or person as one (by document, see `core/same-party`), and renaming
 * several at once, optionally remembering the name for the party's next ones.
 * Only descriptions are written, so the bank lock holds.
 */

export type { SamePartyResult }

const MAX_CANDIDATES = 200

const dateOf = (startMonth: string, day: number) =>
  `${startMonth.slice(0, 8)}${String(day).padStart(2, '0')}`

/** Null when the entry is not the scope's; no candidates when its party is unknown. */
export async function findSamePartyEntries(
  scope: Scope,
  entryId: string,
): Promise<SamePartyResult | null> {
  const client = await db(scope)
  const [source] = await loadEntryRows(client, scope, (q) => q.eq('id', entryId))
  if (source === undefined) return null
  const result: SamePartyResult = {
    reference: {
      id: source.id,
      description: source.description,
      bankDescription: source.bank_description ?? null,
    },
    known: false,
    partyKind: null,
    partyName: source.merchant_name ?? source.counterparty_name ?? null,
    remembered: { name: null, category: null },
    candidates: [],
  }
  const identity = partyIdentity({
    partyKey: source.party_key ?? null,
    bankDescription: source.bank_description ?? null,
  })
  if (identity === null || source.kind === 'transfer') return result
  result.known = true
  result.partyKind = identity.partyKey.startsWith('m:') ? 'm' : 'p'
  result.remembered = await rememberedFor(scope, identity, source.kind)
  const found = await loadEntryRows(client, scope, (q) =>
    q.neq('id', entryId).neq('kind', 'transfer'),
  )
  result.candidates = found
    .filter(
      (r) =>
        r.from_bank &&
        isSameParty(identity, {
          partyKey: r.party_key ?? null,
          bankDescription: r.bank_description ?? null,
        }),
    )
    .sort((a, b) => b.start_month.localeCompare(a.start_month) || b.day - a.day)
    .slice(0, MAX_CANDIDATES)
    .map((r) => ({
      id: r.id,
      kind: r.kind === 'income' ? ('income' as const) : ('expense' as const),
      description: r.description,
      categoryId: r.category_id,
      budgetGroup: r.budget_group,
      date: dateOf(r.start_month, r.day),
      accountId: r.account_id,
      amountCents: r.amount_cents,
    }))
  return result
}

/** What the party already has remembered: its name and its category for `kind`. */
async function rememberedFor(
  scope: Scope,
  identity: PartyIdentity,
  kind: string,
): Promise<SamePartyResult['remembered']> {
  const client = await db(scope)
  const descriptionKey = identity.descriptionKey ?? ''
  const [nameResult, categoryResult] = await Promise.all([
    client
      .from('party_names')
      .select('name')
      .eq('space_id', scope.spaceId)
      .eq('party_key', identity.partyKey)
      .eq('description_key', descriptionKey),
    client
      .from('party_categories')
      .select('category_id, budget_group')
      .eq('space_id', scope.spaceId)
      .eq('party_key', identity.partyKey)
      .eq('description_key', descriptionKey)
      .eq('kind', kind),
  ])
  const names = rows(nameResult)
  const categories = rows(categoryResult)
  const category = categories[0]
  return {
    name: names[0]?.name ?? null,
    category:
      category === undefined
        ? null
        : { categoryId: category.category_id, budgetGroup: category.budget_group },
  }
}

/**
 * Remembers, for the party of `entryId` and its direction, the category and
 * budget group its next bank entries are born with. Nothing when the party is
 * unknown, or neither is set (clearing a choice never forgets one).
 */
export function rememberPartyCategory(
  scope: Scope,
  input: { entryId: string; categoryId: string | null; budgetGroup: string | null },
): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const [source] = await loadEntryRows(client, scope, (q) => q.eq('id', input.entryId))
    if (source === undefined) return fail('not_found')
    const identity = partyIdentity({
      partyKey: source.party_key ?? null,
      bankDescription: source.bank_description ?? null,
    })
    if (identity === null || source.kind === 'transfer') return ok
    const budgetGroup = source.kind === 'expense' ? input.budgetGroup : null
    if (input.categoryId === null && budgetGroup === null) return ok
    const { error } = await client.from('party_categories').upsert(
      {
        user_id: scope.userId,
        space_id: scope.spaceId,
        party_key: identity.partyKey,
        description_key: identity.descriptionKey ?? '',
        kind: source.kind,
        category_id: input.categoryId,
        budget_group: budgetGroup,
      },
      { onConflict: 'space_id,party_key,description_key,kind' },
    )
    if (error) throw error
    return ok
  })
}

export type RenameInput = {
  entryIds: readonly string[]
  name: string
  /** Remember the name for the party of this entry's next bank entries. */
  rememberFromEntryId?: string
}

/**
 * Renames the scope's `entryIds` in one transaction (`rename_entries`, which
 * refuses an entry that is not the space's or a transfer). With
 * `rememberFromEntryId`, the party of that entry keeps the name for its new
 * bank entries; nothing is remembered when its party is unknown.
 */
export function renameEntries(scope: Scope, input: RenameInput): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    let remember: { p_party_key: string; p_description_key: string } | null = null
    if (input.rememberFromEntryId !== undefined) {
      const sourceId = input.rememberFromEntryId
      const [source] = await loadEntryRows(client, scope, (q) => q.eq('id', sourceId))
      if (source === undefined) return fail('not_found')
      const identity = partyIdentity({
        partyKey: source.party_key ?? null,
        bankDescription: source.bank_description ?? null,
      })
      if (identity !== null)
        remember = {
          p_party_key: identity.partyKey,
          p_description_key: identity.descriptionKey ?? '',
        }
    }
    const { error } = await client.rpc('rename_entries', {
      p_space_id: scope.spaceId,
      p_entry_ids: [...new Set(input.entryIds)],
      p_name: input.name,
      ...remember,
    })
    if (error) throw error
    return ok
  })
}
