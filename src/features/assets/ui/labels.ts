import type { Investment, Yield } from '@/features/assets/core/assets'
import { formatPercent } from '@/features/ledger/core/format'

/** "100% do CDI", or null when the bank does not say. */
export function rateLabel({ ratePercent, rateType }: Investment): string | null {
  if (ratePercent === null || rateType === null) return null
  return `${formatPercent(ratePercent / 100)} do ${rateType}`
}

/** "3,2% (13,1% ao ano)", or null when there is no telling. */
export function yieldLabel(found: Yield | null): string | null {
  if (found === null) return null
  const yearly = found.yearly === null ? '' : ` (${formatPercent(found.yearly)} ao ano)`
  return `${formatPercent(found.total)}${yearly}`
}
