import type { AgentAccess } from '@/features/agents/core/access'
import { pick } from '@/features/agents/core/present'
import type { Caller } from '@/features/ledger/adapters/use-case'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { resolveScope } from '@/features/spaces/adapters/space.repo'
import { DEFAULT_TIME_ZONE, timeZoneOf } from '@/lib/time-zone'
import type { BackendRead } from '@cbrl/next/server'
import { z } from 'zod'
import type { Operator } from './operator'

export type ToolContext = {
  userId: string
  /** `YYYY-MM-DD` in São Paulo, the banks' day. */
  today: string
  now: Date
  operator: Operator
}

export type Tool = {
  name: string
  title: string
  description: string
  access: AgentAccess
  /** Takes something away: clients ask the person before. */
  destructive?: boolean
  input: z.ZodObject
  run: (context: ToolContext, input: unknown) => Promise<unknown>
}

/** A tool, its input validated. */
export function tool<S extends z.ZodObject>(
  spec: Omit<Tool, 'input' | 'run'> & {
    input: S
    run: (context: ToolContext, input: z.output<S>) => Promise<unknown>
  },
): Tool {
  return { ...spec, run: (context, input) => spec.run(context, spec.input.parse(input)) }
}

export const spaceInput = z
  .string()
  .optional()
  .describe('Nome ou id do espaço (ex.: uma empresa). Sem ele, o Pessoal.')

/** The server never knows the person's device: the agent does. */
export const timeZoneInput = z
  .string()
  .refine((zone) => timeZoneOf(zone) === zone, 'Fuso desconhecido. Ex.: America/Manaus.')
  .default(DEFAULT_TIME_ZONE)
  .describe('Fuso da pessoa, para os horários de "reason" (ex.: America/Manaus).')

/** Who is calling, in the space they named. Only ever one of their own. */
export async function callerIn(
  { userId, today }: ToolContext,
  wanted: string | undefined,
): Promise<Caller & { space: string; otherSpaces: string[] }> {
  const { space, spaces } = await resolveScope(userId, undefined)
  const active = spaces.filter((s) => !s.archived)
  const chosen =
    wanted === undefined ? space : pick(active, wanted, { what: 'Espaço', nameOf: (s) => s.name })
  return {
    scope: { userId, spaceId: chosen.id },
    today,
    space: chosen.name,
    otherSpaces: active.filter((s) => s.id !== chosen.id).map((s) => s.name),
  }
}

/** What a loader of the screens read. */
export function read<T>(result: BackendRead<T>): T {
  if (!result.ok) throw new Error('backend read unavailable')
  return result.data
}

/** A refusal of a use case is the answer, in the words the app uses. */
export class Refused extends Error {}

export function succeeded(result: ActionResult): Extract<ActionResult, { ok: true }> {
  if (!result.ok) throw new Refused(result.error)
  return result
}

export function accepted(given: ActionResult): { undo: string | null } {
  const result = succeeded(given)
  return { undo: result.undo ?? null }
}
