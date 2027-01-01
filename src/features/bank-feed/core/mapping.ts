import { nameSchema } from '@/features/ledger/core/schemas'
import type { AccountType } from '@/features/ledger/core/types'
import { z } from 'zod'

/**
 * The Fluxi account a bank feed account (Pluggy) feeds. A credit-card feed account is ONE card
 * account in Pluggy even when several physical/virtual cards share its limit:
 * every card's transactions arrive on it, so it maps to one credit account.
 */

/** Type of the account "Usar no Fluxi" makes for a feed account. */
export function createdTypeFor(feedType: string): AccountType {
  return feedType === 'CREDIT' ? 'credit' : 'checking'
}

/** The feed's balance as the ledger holds it: a card's open bill is debt (negative). */
export function ledgerBalanceOf(feedType: string, balanceCents: number): number {
  return feedType === 'CREDIT' ? -balanceCents : balanceCents
}

export const linkFeedAccountSchema = z.object({
  feedAccountId: z.uuid('Conta do banco inválida.'),
})

export const renameFeedAccountSchema = linkFeedAccountSchema.extend({ name: nameSchema })
