import type { AccountType } from './types'

/** One account of the space, as Configurações → Conexões e contas lists it. */
export type ManagedAccount = {
  id: string
  bankId: string
  bankName: string
  name: string
  type: AccountType
  archived: boolean
  /** Balance at the end of today; 0 when archived (it counts nowhere, the list does not show it). */
  balanceCents: number
  /** A bank feed is mapped to it. */
  connected: boolean
  /** Last 4 digits of the bank accounts / cards mapped onto it ("••4821"). */
  numberHints: string[]
  /** Nothing in it, and archived or fed by the bank: it can go (`delete_unused_account`). */
  deletable: boolean
}
