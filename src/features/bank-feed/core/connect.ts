import { z } from 'zod'

/** The credentials of a person's own access to Pluggy (Pluggy Passport → Acesso via API). */
export const accessSchema = z.object({
  clientId: z.uuid('O Client ID não parece certo. Copie de novo do Passport.'),
  clientSecret: z
    .string()
    .trim()
    .min(16, 'O Client Secret não parece certo. Copie de novo do Passport.')
    .max(200, 'O Client Secret não parece certo. Copie de novo do Passport.'),
})
export type PluggyAccess = z.infer<typeof accessSchema>

/** A bank's code in the Passport ("itemId"). */
export const itemIdSchema = z.uuid('O código do banco não parece certo. Copie de novo do Passport.')

/**
 * What the app asks the `pluggy-sync` function for on behalf of the signed-in
 * user (see `adapters/connect.ts`). The feed's owner: a short-lived token that
 * opens Pluggy's window, and to remember the connection it made. Anyone else:
 * to keep their own access, with its first bank, and to add another bank.
 */
export const connectRequestSchema = z.discriminatedUnion('ask', [
  z.object({
    ask: z.literal('token'),
    /** Where phones land once the bank is authorized; https only (Pluggy refuses the rest). */
    returnTo: z.url({ protocol: /^https$/ }).optional(),
  }),
  z.object({ ask: z.literal('remember'), itemId: z.uuid() }),
  z.object({ ask: z.literal('bring'), access: accessSchema, itemId: itemIdSchema }),
  z.object({ ask: z.literal('add'), itemId: itemIdSchema }),
])

export type ConnectRequest = z.infer<typeof connectRequestSchema>

/** Why the function did not take an access or a bank; anything else is a failure. */
export const BRING_REFUSALS = ['access refused', 'bank not found', 'no access'] as const
export type BringRefusal = (typeof BRING_REFUSALS)[number]
export const bringAnswerSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.enum(BRING_REFUSALS) }),
])

/** The function's answer to `token`. */
export const connectTokenSchema = z.object({ token: z.string().min(1) })

/** Meu Pluggy's connector: the one free for one's own accounts. */
export const MEU_PLUGGY_CONNECTOR = 200
