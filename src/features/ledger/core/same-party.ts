import { descriptionKey } from './similar'

/**
 * "Rename once, for the same party": which bank entries are certainly with the
 * same company or person as another. Never by name: only by `party_key`, the
 * keyed hash of a document the sync derives (see `partyKeyOf`):
 *
 * - `p:` the other side of a transfer, by its full CPF/CNPJ as the institution
 *   reports it: the same document is the same party.
 * - `m:` the merchant's CNPJ of a purchase, from Pluggy's enrichment: a payment
 *   facilitator's CNPJ can stand for many shops, so a merchant party also
 *   needs the same normalized bank description.
 *
 * An entry without a party key (no document, a masked one, or synced before
 * the key existed) is never the same party as anything.
 */

export type PartyEntry = { partyKey: string | null; bankDescription: string | null }

/** What identifies a party: its key, plus the description key for a merchant party. */
export type PartyIdentity = { partyKey: string; descriptionKey: string | null }

export function partyIdentity(entry: PartyEntry): PartyIdentity | null {
  const { partyKey } = entry
  if (partyKey === null || partyKey === '') return null
  if (partyKey.startsWith('p:')) return { partyKey, descriptionKey: null }
  if (!partyKey.startsWith('m:')) return null
  const key = descriptionKey(entry.bankDescription ?? '')
  return key === '' ? null : { partyKey, descriptionKey: key.slice(0, 200) }
}

export function isSameParty(identity: PartyIdentity, entry: PartyEntry): boolean {
  const other = partyIdentity(entry)
  return (
    other !== null &&
    other.partyKey === identity.partyKey &&
    other.descriptionKey === identity.descriptionKey
  )
}

export type SamePartyCandidate = {
  id: string
  kind: 'income' | 'expense'
  description: string
  categoryId: string | null
  budgetGroup: string | null
  /** `YYYY-MM-DD`. */
  date: string
  accountId: string
  amountCents: number
}

export type SamePartyResult = {
  reference: { id: string; description: string; bankDescription: string | null }
  /** Whether the party is known (by document): without it nothing is offered. */
  known: boolean
  /** `m` = a merchant (company), `p` = the other side of a transfer. */
  partyKind: 'm' | 'p' | null
  /** Who the bank says the party is (merchant or transfer side), for the dialog. */
  partyName: string | null
  /** What new entries of the party are born with, if the user remembered it. */
  remembered: {
    name: string | null
    category: { categoryId: string | null; budgetGroup: string | null } | null
  }
  /** The other bank entries of the same party, newest first. */
  candidates: SamePartyCandidate[]
}
