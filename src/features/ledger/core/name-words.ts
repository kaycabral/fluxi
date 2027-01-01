import { descriptionKey } from './similar.ts'

/**
 * Who a transaction is with, by the words of its names. Only relative imports
 * with their extension: the bank sync (Deno) runs this module too.
 */

/** Bank jargon that says nothing about who was paid. */
export const JARGON: readonly string[] = (
  'pagamento pagto pago paga pix qrcode code boleto compra debito credito cartao conta corrente ' +
  'transferencia enviada enviado recebida recebido saida entrada saque deposito parcela mensal ' +
  'banco brasil ltda eireli servicos servico tecnologia comercio com para pelo pela dos das'
).split(' ')
const IS_JARGON = new Set(JARGON)

/** The names a bank transaction has: the user's, and what the bank says. */
export type BankNames = {
  description: string
  merchantName?: string | null
  counterpartyName?: string | null
  bankDescription?: string | null
}

function nameWords(...texts: (string | null | undefined)[]): Set<string> {
  const words = descriptionKey(texts.filter((t) => t != null).join(' ')).split(' ')
  return new Set(words.filter((w) => w.length >= 3 && !IS_JARGON.has(w)))
}

/**
 * Whether what the user called `plan` says who the other one is, by any of the
 * names the bank gives it; with null, whether it names anyone at all ("Pix" does not).
 */
export function shareName(plan: { description: string }, real: BankNames | null): boolean {
  const planned = nameWords(plan.description)
  if (real === null) return planned.size > 0
  const said = nameWords(
    real.description,
    real.merchantName,
    real.counterpartyName,
    real.bankDescription,
  )
  return [...said].some((word) => planned.has(word))
}
