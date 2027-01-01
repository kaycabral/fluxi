import type { CardStatus } from './feed'

/** What is wrong with a card, as the bank reports it; null while it works (or nothing is known). */
export function cardTrouble(status: CardStatus | null): string | null {
  if (status === 'blocked') return 'Cartão bloqueado'
  if (status === 'cancelled') return 'Cartão cancelado'
  return null
}
