import 'server-only'

import { rows } from '@/db'
import { loadEntryRows } from './ledger.repo'
import type { Scope } from './scope-filter'
import { db, fail, guarded, ok, type WriteResult } from './write-base'

/**
 * Who a CPF is: the name shown on every transaction with that person, past and
 * to come, over whatever the bank sent (it often sends only the CPF). Kept by
 * the party key, never by the document itself. An empty name goes back to the
 * bank's. Descriptions are not touched (see `rename.write.ts`).
 */
export function namePerson(
  scope: Scope,
  { entryId, name }: { entryId: string; name: string },
): Promise<WriteResult> {
  return guarded(async () => {
    const client = await db(scope)
    const [entry] = await loadEntryRows(client, scope, (q) => q.eq('id', entryId))
    if (entry === undefined) return fail('not_found')
    const key = entry.party_key ?? null
    if (key === null || !key.startsWith('p:')) return fail('invalid_reference')
    const person = { space_id: scope.spaceId, party_key: key }
    if (name === '') {
      const { error } = await client.from('party_people').delete().match(person)
      if (error) throw error
      return ok
    }
    const renamed = rows(
      await client.from('party_people').update({ name }).match(person).select('party_key'),
    )
    if (renamed.length > 0) return ok
    const { error } = await client
      .from('party_people')
      .insert({ ...person, user_id: scope.userId, name })
    if (error) throw error
    return ok
  })
}
