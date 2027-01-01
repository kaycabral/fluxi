import { formatCnpj, formatCpf } from '@cbrl/br/tax-id'
import { displayParty } from './text-case'
import type { Entry } from './types'

/** Who the bank says this entry was with: the merchant, else the transfer's other side. */
export function counterpartyOf(
  entry: Pick<Entry, 'merchantName' | 'counterpartyName'>,
): string | null {
  return entry.merchantName ?? entry.counterpartyName ?? null
}

/** {@link counterpartyOf} as shown. */
export function partyName(entry: Pick<Entry, 'merchantName' | 'counterpartyName'>): string | null {
  const name = counterpartyOf(entry)
  return name === null ? null : displayParty(name)
}

/** The CPF/CNPJ of {@link counterpartyOf}, labeled: "CPF 123.456.789-09"; null = the bank did not say. */
function documentText(document: string | null | undefined): string | null {
  if (!document) return null
  const digits = document.replace(/\D/g, '')
  if (digits.length === 11) return `CPF ${formatCpf(document)}`
  return digits.length === 14 ? `CNPJ ${formatCnpj(document)}` : document
}

/** Who the bank says the other side is, with how to name it: "Estabelecimento", or "Para"/"De". */
export type Counterparty = { label: string; text: string }

/** What the screens show of the other side: its name and its document, whichever the bank sent. */
export function counterpartyInfo(
  entry: Pick<Entry, 'merchantName' | 'counterpartyName' | 'counterpartyDocument' | 'amountCents'>,
): Counterparty | null {
  const parts = [partyName(entry), documentText(entry.counterpartyDocument)].filter(
    (part) => part !== null,
  )
  if (parts.length === 0) return null
  const direction = entry.amountCents < 0 ? 'Para' : 'De'
  return {
    label: entry.merchantName === null ? direction : 'Estabelecimento',
    text: parts.join(' · '),
  }
}

/** Whether the other side is a person the user can name: a CPF, and no merchant. */
export function isPerson(entry: Pick<Entry, 'merchantName' | 'counterpartyDocument'>): boolean {
  if (entry.merchantName !== null) return false
  return (entry.counterpartyDocument ?? '').replace(/\D/g, '').length === 11
}
