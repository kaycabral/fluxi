/** What the bank feed keeps of an account and of a transaction, whoever brings them. */

export const HOLDER_TYPES = ['person', 'company'] as const
export type HolderType = (typeof HOLDER_TYPES)[number]

/**
 * Open Finance serves a rolling 12-month window (Resolução Conjunta nº 1).
 * The feed only trusts "missing = removed" a few days inside it, so a row at
 * the window's edge is never deleted just because it rolled out.
 */
export const COVERED_DAYS = 360

export function coveredFrom(today: string, days: number = COVERED_DAYS): string {
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

export const CARD_STATUSES = ['active', 'blocked', 'cancelled'] as const
export type CardStatus = (typeof CARD_STATUSES)[number]

/** Pluggy's `creditData.status` (`ACTIVE`/`BLOCKED`/`CANCELLED`) → the stored card status. */
export function cardStatusOf(status: string | null | undefined): CardStatus | null {
  const value = status?.trim().toLowerCase()
  return CARD_STATUSES.find((s) => s === value) ?? null
}

export type FeedAccountRow = {
  externalId: string
  itemId: string
  institution: string
  name: string
  type: string
  subtype: string
  balanceCents: number
  /** Last 4 digits of the account / card number, to tell accounts apart ("••4821"). */
  numberHint: string | null
  /** A card's status as Pluggy reports it; null for bank accounts or when unknown. */
  cardStatus: CardStatus | null
  /** Holder kind from the account's document; the document itself is dropped. */
  holderType: HolderType | null
  /** HMAC of a company holder's CNPJ; null for persons or without the secret. */
  holderKey: string | null
}

export type FeedTransactionRow = {
  externalId: string
  date: string
  amountCents: number
  description: string
  status: 'POSTED' | 'PENDING'
  category: string | null
  operationType: string | null
  installmentNumber: number | null
  totalInstallments: number | null
  billMonth: string | null
  /** The merchant's trade name, else its legal name. */
  merchantName: string | null
  merchantCategory: string | null
  /** The other side of a transfer: who received an outgoing one, who paid an incoming one. */
  counterpartyName: string | null
  /** The CPF/CNPJ of that other side (or of the merchant), as the institution writes it. */
  counterpartyDocument: string | null
  /** What the merchant sells, by the card network (ISO 18245). */
  merchantMcc: number | null
  /** The full instant the institution reports; midnight when it only knows the day. */
  occurredAt: string | null
  bankOrder: number | null
  /** A keyed hash of who the other party is; set by the sync, null until then. */
  partyKey: string | null
}
