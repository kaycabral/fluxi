import type { FluxiClient } from '@/db'
import { presentQuality, qualitySchema } from '@/features/agents/core/quality'
import { ENV_KEYS, TOKEN_HEADER } from '@/features/bank-feed/adapters/sync-env'
import { connectionHealth, connectionStatusOf } from '@/features/bank-feed/core/health'
import { INCOME_CATEGORY_GROUP } from '@/features/ledger/core/defaults'
import { GRACE_DAYS } from '@/features/ledger/core/forecast'
import { JARGON } from '@/features/ledger/core/name-words'
import { z } from 'zod'
import { timeZoneInput, tool } from './tool'

/**
 * The tools of who runs Fluxi (`FLUXI_SYNC_USER_ID`): whether it works, and for
 * whom it does not. The database only tells states, counts and sizes
 * (`operator_*`), so no one else's money is ever in reach.
 */

export type Operator = {
  admin: FluxiClient
  /** The bank sync of `person`, or of the operator; runs on after the answer. */
  sync: (person: string | null) => void
}

/** The plan's limit. */
const FREE_DATABASE_BYTES = 500 * 1024 * 1024
const megabytes = (bytes: number) => Math.round(bytes / 104_857.6) / 10

const healthSchema = z.object({
  database_bytes: z.number(),
  raw_records_bytes: z.number(),
  people: z.number(),
  connections: z.number(),
  last_checked_at: z.string().nullable(),
  agent_calls_24h: z.record(z.string(), z.number()),
})

const health = tool({
  name: 'system_health',
  title: 'Saúde do sistema',
  description:
    'Administração: tamanho do banco e quanto falta para o limite grátis, pessoas, conexões, última sincronização, os agentes conectados (com a validade de cada um) e o que chamaram (sem conteúdo). Agente que o dono não reconhece: avise.',
  access: 'operate',
  input: z.strictObject({
    days: z.number().int().min(1).max(90).default(7).describe('Dias da auditoria dos agentes.'),
  }),
  async run(context, { days }) {
    const { admin } = context.operator
    const [system, calls, agents] = await Promise.all([
      admin.rpc('operator_health').throwOnError(),
      admin.rpc('operator_agent_calls', { p_days: days }).throwOnError(),
      admin.rpc('operator_agents').throwOnError(),
    ])
    const state = healthSchema.parse(system.data)
    return {
      database_mb: megabytes(state.database_bytes),
      database_limit_mb: megabytes(FREE_DATABASE_BYTES),
      database_used_percent: Math.round((state.database_bytes / FREE_DATABASE_BYTES) * 100),
      raw_bank_records_mb: megabytes(state.raw_records_bytes),
      people: state.people,
      connections: state.connections,
      last_sync_at: state.last_checked_at,
      agents_connected: agents.data,
      agent_calls_24h: state.agent_calls_24h,
      agent_calls: calls.data,
    }
  },
})

const people = tool({
  name: 'people_connections',
  title: 'Conexões das pessoas',
  description:
    'Administração: cada pessoa (e-mail mascarado), de onde veio ao criar a conta (canal, fonte e link; nulo = anterior a 01/2027 ou não registrado), a chave da Pluggy dela e o estado de cada banco conectado. Sem valores nem transações.',
  access: 'operate',
  input: z.strictObject({
    only_problems: z.boolean().default(false).describe('Só as conexões que não estão bem.'),
    time_zone: timeZoneInput,
  }),
  async run(context, { only_problems: onlyProblems, time_zone: timeZone }) {
    const { admin } = context.operator
    const [{ data }, origins] = await Promise.all([
      admin.rpc('operator_people').throwOnError(),
      admin.rpc('operator_signup_origins').throwOnError(),
    ])
    const originOf = new Map(origins.data.map(({ person, ...origin }) => [person, origin]))
    const clock = { now: context.now, timeZone }
    const byPerson = Map.groupBy(data, (row) => row.person)
    return {
      time_zone: timeZone,
      people: [...byPerson].map(([person, rows]) => ({
        person,
        email: rows[0]?.email,
        since: rows[0]?.created_at,
        came_from: originOf.get(person) ?? null,
        own_pluggy_key: rows[0]?.pluggy_access ?? 'none',
        connections: rows
          // Someone with no bank still has a row, with nothing of a connection in it.
          .filter((row) => row.institution !== null || row.item_status !== null)
          .map((row) => {
            const state = connectionHealth(operatorStatus(row), clock)
            return {
              bank: row.institution,
              status: row.paused ? 'paused' : state.level,
              reason: state.reason,
              error_code: row.error_code,
              bank_updated_at: state.updatedAt,
              fluxi_checked_at: state.checkedAt,
            }
          })
          .filter((c) => !onlyProblems || (c.status !== 'ok' && c.status !== 'paused')),
      })),
    }
  },
})

const dateOrNull = (value: string | null) => (value === null ? null : new Date(value))

type PeopleRow = {
  item_status: string | null
  execution_status: string | null
  error_code: string | null
  last_updated_at: string | null
  next_sync_at: string | null
  consent_expires_at: string | null
  consent_until: string | null
  institution_health: string | null
  checked_at: string | null
}

const operatorStatus = (row: PeopleRow) =>
  connectionStatusOf({
    itemStatus: row.item_status,
    executionStatus: row.execution_status,
    errorCode: row.error_code,
    lastUpdatedAt: dateOrNull(row.last_updated_at),
    nextSyncAt: dateOrNull(row.next_sync_at),
    consentExpiresAt: dateOrNull(row.consent_expires_at),
    consentUntil: dateOrNull(row.consent_until),
    institutionHealth: row.institution_health,
    checkedAt: dateOrNull(row.checked_at),
  })

const quality = tool({
  name: 'quality_report',
  title: 'Qualidade do que é automático',
  description:
    'Administração: como acerta o que o Fluxi faz sozinho (recorrências, previsões, categorias, nomes, renda, saldo), somando todas as pessoas, só em contagens e percentuais. Mostra onde olhar, não a causa: esta se investiga com os dados do próprio dono, no servidor fluxi.',
  access: 'operate',
  input: z.strictObject({
    days: z.number().int().min(1).max(365).default(90).describe('Quantos dias para trás.'),
  }),
  async run(context, { days }) {
    const { data } = await context.operator.admin
      .rpc('operator_quality', {
        p_days: days,
        p_grace: GRACE_DAYS,
        p_jargon: [...JARGON],
        p_income_group: INCOME_CATEGORY_GROUP,
      })
      .throwOnError()
    return { days, ...presentQuality(qualitySchema.parse(data)) }
  },
})

const syncNow = tool({
  name: 'sync_now',
  title: 'Sincronizar agora',
  description:
    'Administração: lê de novo na Pluggy as conexões de uma pessoa (o "person" de people_connections) ou, sem ela, as suas. Não pede nada novo ao banco: isso é a cada 24 h. Confira o resultado em people_connections depois de um minuto.',
  access: 'operate',
  input: z.strictObject({ person: z.uuid().optional() }),
  run(context, { person }) {
    const { sync } = context.operator
    sync(person === undefined || person === context.userId ? null : person)
    return Promise.resolve({ started: true })
  },
})

export const OPERATOR_TOOLS = [health, people, quality, syncNow]

/** Calls the bank sync as the scheduler does (`pluggy-sync`). */
export async function requestSync(
  { supabaseUrl, token }: { supabaseUrl: string; token: string },
  person: string | null,
): Promise<void> {
  if (token === '') throw new Error(`${ENV_KEYS.token} is not set`)
  const response = await fetch(`${supabaseUrl}/functions/v1/pluggy-sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [TOKEN_HEADER]: token },
    body: JSON.stringify(person === null ? {} : { user: person }),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error(`pluggy-sync answered ${response.status}`)
}
