import { z } from 'zod'

/** `fromId`: the account kept by hand, which goes; `intoId`: the bank-fed one, which stays. */
export const mergeAccountsSchema = z.object({
  fromId: z.uuid('Conta inválida.'),
  intoId: z.uuid('Conta inválida.'),
})
export type MergeInput = z.infer<typeof mergeAccountsSchema>
