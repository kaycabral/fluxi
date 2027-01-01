/**
 * A bank connection's "sign of life": what the sync last read from Pluggy
 * (`bank_feed_items`) turned into a traffic light with a pt-BR reason. Pure:
 * `now` and the viewer's time zone are parameters.
 */

/** Health fields as stored per connection (ISO instants; null = unknown). */
export type ConnectionStatus = {
  itemStatus: string | null
  executionStatus: string | null
  errorCode: string | null
  lastUpdatedAt: string | null
  nextSyncAt: string | null
  consentExpiresAt: string | null
  /** Until when the consent had been granted, before it ended. */
  consentUntil: string | null
  institutionHealth: string | null
  /** When our sync last read the item; null = never. */
  checkedAt: string | null
}

/** The health columns of a `bank_feed_items` row (timestamps as the driver returns them). */
export type ConnectionStatusRow = {
  itemStatus: string | null
  executionStatus: string | null
  errorCode: string | null
  lastUpdatedAt: Date | null
  nextSyncAt: Date | null
  consentExpiresAt: Date | null
  consentUntil: Date | null
  institutionHealth: string | null
  checkedAt: Date | null
}

const iso = (value: Date | null) => value?.toISOString() ?? null

/** A stored row → serializable {@link ConnectionStatus} (ISO strings). */
export function connectionStatusOf(row: ConnectionStatusRow): ConnectionStatus {
  return {
    itemStatus: row.itemStatus,
    executionStatus: row.executionStatus,
    errorCode: row.errorCode,
    lastUpdatedAt: iso(row.lastUpdatedAt),
    nextSyncAt: iso(row.nextSyncAt),
    consentExpiresAt: iso(row.consentExpiresAt),
    consentUntil: iso(row.consentUntil),
    institutionHealth: row.institutionHealth,
    checkedAt: iso(row.checkedAt),
  }
}

/** Never read by the sync. */
export const NEVER_CHECKED: ConnectionStatus = {
  itemStatus: null,
  executionStatus: null,
  errorCode: null,
  lastUpdatedAt: null,
  nextSyncAt: null,
  consentExpiresAt: null,
  consentUntil: null,
  institutionHealth: null,
  checkedAt: null,
}

export type HealthLevel = 'ok' | 'warn' | 'error' | 'unknown'

export type ConnectionHealth = {
  level: HealthLevel
  reason: string
  /** Pluggy is updating it right now. */
  inProgress: boolean
  /** "Próxima atualização: 27/11 às 06:00", when Pluggy scheduled one. */
  next: string | null
  /** When Pluggy last fetched it from the bank (ISO instant), as last read; null = never. */
  updatedAt: string | null
  /** When the sync last read it from Pluggy, new data or not (ISO instant); null = never. */
  checkedAt: string | null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Meu Pluggy auto-syncs every 24h; past 36h something is off. */
export const STALE_AFTER_MS = 36 * HOUR
/** Warn this many days before the Open Finance consent runs out. */
export const CONSENT_WARN_DAYS = 30

/** The institution asks the user to act (log in again, authorize, unlock). */
const NEEDS_USER = new Set([
  'INVALID_CREDENTIALS',
  'ACCOUNT_LOCKED',
  'ACCOUNT_NEEDS_ACTION',
  'ACCOUNT_CREDENTIALS_RESET',
  'USER_AUTHORIZATION_PENDING',
  'USER_AUTHORIZATION_NOT_GRANTED',
  'USER_INPUT_TIMEOUT',
])
const EXPIRED = new Set(['CONSENT_EXPIRED', 'USER_AUTHORIZATION_EXPIRED'])
/** The user stopped sharing the bank's data, at the bank or in Meu Pluggy. */
const REVOKED = new Set(['USER_AUTHORIZATION_REVOKED', 'CONSENT_REVOKED'])
/** What the sync records for an item Pluggy no longer has (`bank_sync_item_gone`). */
const GONE = 'DELETED'
const NEEDS_USER_STATUSES = new Set(['LOGIN_ERROR', 'WAITING_USER_INPUT'])
/** The last execution failed on Pluggy's or the institution's side. */
const FAILED = new Set(['ERROR', 'SITE_NOT_AVAILABLE', 'CONNECTION_ERROR'])

const dayKey = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)

const hourMinute = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date)

const dayMonth = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
  }).format(date)

const dayMonthYear = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)

/** Calendar days from `a` to `b` in `timeZone`. */
function calendarDays(a: Date, b: Date, timeZone: string): number {
  return Math.round((Date.parse(dayKey(b, timeZone)) - Date.parse(dayKey(a, timeZone))) / DAY)
}

/** "hoje às 06:02", "ontem às 06:02", "há 3 dias". */
export function updatedLabel(at: Date, now: Date, timeZone: string): string {
  const days = calendarDays(at, now, timeZone)
  if (days <= 0) return `hoje às ${hourMinute(at, timeZone)}`
  if (days === 1) return `ontem às ${hourMinute(at, timeZone)}`
  return `há ${days} dias`
}

/** "hoje às 06:00", "amanhã às 06:00", "27/11 às 06:00". */
function upcomingLabel(at: Date, now: Date, timeZone: string): string {
  const days = calendarDays(now, at, timeZone)
  if (days === 0) return `hoje às ${hourMinute(at, timeZone)}`
  if (days === 1) return `amanhã às ${hourMinute(at, timeZone)}`
  return `${dayMonth(at, timeZone)} às ${hourMinute(at, timeZone)}`
}

const parse = (value: string | null): Date | null => {
  if (value === null) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : new Date(ms)
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The moment and the zone health is told in. */
export type Clock = { now: Date; timeZone: string }

type Verdict = { level: HealthLevel; reason: string; inProgress?: boolean }

/** A consent that ends more than this before its term did not run its course. */
const EARLY_END_MS = 2 * DAY

/**
 * Disconnected inside Meu Pluggy: reported as an expired authorization, with
 * the expiry moved to that moment, well before the date it was granted until.
 */
function endedEarly(status: ConnectionStatus): boolean {
  const expired = EXPIRED.has(status.executionStatus ?? '') || EXPIRED.has(status.errorCode ?? '')
  const at = parse(status.consentExpiresAt)
  const until = parse(status.consentUntil)
  return expired && at !== null && until !== null && until.getTime() - at.getTime() > EARLY_END_MS
}

/**
 * The sharing was ended on purpose: nothing to fix, so never an alert. It goes
 * back to normal by itself if the connection syncs again.
 */
export function isEnded(status: ConnectionStatus): boolean {
  return (
    status.itemStatus === GONE ||
    REVOKED.has(status.executionStatus ?? '') ||
    REVOKED.has(status.errorCode ?? '') ||
    endedEarly(status)
  )
}

/** The institution or the last execution failed: the user has to act. */
function errorOf(status: ConnectionStatus, item: string, now: Date): Verdict | null {
  const execution = status.executionStatus ?? ''
  const code = status.errorCode ?? ''
  const consent = parse(status.consentExpiresAt)
  const expired = consent !== null && consent.getTime() <= now.getTime()
  if (expired || EXPIRED.has(execution) || EXPIRED.has(code)) {
    return { level: 'error', reason: 'Consentimento vencido: renove no Meu Pluggy' }
  }
  if (NEEDS_USER_STATUSES.has(item) || NEEDS_USER.has(execution) || NEEDS_USER.has(code)) {
    return { level: 'error', reason: 'O banco pediu nova autorização: reconecte no Meu Pluggy' }
  }
  if (FAILED.has(execution) || FAILED.has(code)) {
    return { level: 'error', reason: 'A última atualização falhou' }
  }
  return null
}

/** Working: ok, or late, in progress or about to need attention (warn). */
function warningOf(
  status: ConnectionStatus,
  item: string,
  checkedAt: Date,
  { now, timeZone }: Clock,
): Verdict {
  if (item === 'UPDATING') return { level: 'warn', reason: 'Atualizando agora…', inProgress: true }
  const updated = parse(status.lastUpdatedAt)
  if (item === 'OUTDATED') {
    const when = updated === null ? '' : ` (última ${updatedLabel(updated, now, timeZone)})`
    return {
      level: 'warn',
      reason: `Dados desatualizados: a última atualização não terminou${when}`,
    }
  }
  if (now.getTime() - checkedAt.getTime() > STALE_AFTER_MS) {
    return {
      level: 'warn',
      reason: `Última verificação do Fluxi: ${updatedLabel(checkedAt, now, timeZone)}`,
    }
  }
  if (updated === null) return { level: 'warn', reason: 'Sem data da última atualização' }
  if (now.getTime() - updated.getTime() > STALE_AFTER_MS) {
    return { level: 'warn', reason: `Atualizada ${updatedLabel(updated, now, timeZone)}` }
  }
  if (status.institutionHealth !== null && status.institutionHealth !== 'ONLINE') {
    return { level: 'warn', reason: 'Instituição instável no momento' }
  }
  const consent = parse(status.consentExpiresAt)
  const days = consent === null ? Infinity : Math.ceil((consent.getTime() - now.getTime()) / DAY)
  if (days <= CONSENT_WARN_DAYS) {
    return { level: 'warn', reason: `Consentimento vence em ${plural(days, 'dia', 'dias')}` }
  }
  return { level: 'ok', reason: `Atualizada ${updatedLabel(updated, now, timeZone)}` }
}

export function connectionHealth(status: ConnectionStatus, clock: Clock): ConnectionHealth {
  const { now, timeZone } = clock
  const nextAt = parse(status.nextSyncAt)
  const next =
    nextAt !== null && nextAt.getTime() > now.getTime()
      ? `Próxima atualização: ${upcomingLabel(nextAt, now, timeZone)}`
      : null
  const checkedAt = parse(status.checkedAt)
  const item = status.itemStatus
  const verdict: Verdict =
    checkedAt === null || item === null
      ? { level: 'unknown', reason: 'Ainda não verificada pela sincronização' }
      : (errorOf(status, item, now) ?? warningOf(status, item, checkedAt, clock))
  return {
    level: verdict.level,
    reason: verdict.reason,
    inProgress: verdict.inProgress ?? false,
    next,
    updatedAt: parse(status.lastUpdatedAt)?.toISOString() ?? null,
    checkedAt: checkedAt?.toISOString() ?? null,
  }
}

/** The oldest of `instants` (ISO), null when any is null (never fetched) or there are none. */
export function oldestUpdate(instants: readonly (string | null)[]): string | null {
  if (instants.length === 0 || instants.includes(null)) return null
  return instants.reduce((oldest, at) =>
    at !== null && oldest !== null && at < oldest ? at : oldest,
  )
}

/**
 * When something last happened (the sync, the banks' data), next to "Saldo hoje": "hoje,
 * 06:00" and "ontem, 06:00" for the recent days, the full date past that
 * ("23/11 às 06:00", with the year when it is not `today`'s). `today` is
 * `YYYY-MM-DD` in `timeZone`, so server and client render the same text.
 */
export function lastUpdateLabel(updatedAt: string, today: string, timeZone: string): string {
  const at = new Date(updatedAt)
  const day = dayKey(at, timeZone)
  const days = Math.round((Date.parse(today) - Date.parse(day)) / DAY)
  if (days <= 0) return `hoje, ${hourMinute(at, timeZone)}`
  if (days === 1) return `ontem, ${hourMinute(at, timeZone)}`
  const date =
    day.slice(0, 4) === today.slice(0, 4) ? dayMonth(at, timeZone) : dayMonthYear(at, timeZone)
  return `${date} às ${hourMinute(at, timeZone)}`
}

const SEVERITY: Record<HealthLevel, number> = { unknown: 0, ok: 1, warn: 2, error: 3 }

/** The most severe of several connections' health (a bank fed by more than one). */
export function worstHealth(healths: readonly ConnectionHealth[]): ConnectionHealth | null {
  let worst: ConnectionHealth | null = null
  for (const health of healths) {
    if (worst === null || SEVERITY[health.level] > SEVERITY[worst.level]) worst = health
  }
  return worst
}

/** Key of a connected bank with no linked account in "Saldo hoje" (`withConnectedBanks`). */
export const connectionBankKey = (institution: string) => `connection:${institution}`

/**
 * Health per "Saldo hoje" bank: a fluxi bank fed by connections takes the
 * worst of them; a connection with no linked account is keyed by its
 * institution ({@link connectionBankKey}). Manual banks get no entry, nor
 * does an ended connection: its bank is one like any other.
 */
export function healthByBank(
  connections: readonly {
    bankIds: readonly string[]
    institution: string | null
    status: ConnectionStatus
  }[],
  clock: Clock,
): Record<string, ConnectionHealth> {
  const byKey = new Map<string, ConnectionHealth[]>()
  const add = (key: string, health: ConnectionHealth) =>
    byKey.set(key, [...(byKey.get(key) ?? []), health])
  for (const connection of connections) {
    if (isEnded(connection.status)) continue
    const health = connectionHealth(connection.status, clock)
    if (connection.bankIds.length > 0) {
      for (const bankId of connection.bankIds) add(bankId, health)
    } else if (connection.institution !== null) {
      add(connectionBankKey(connection.institution), health)
    }
  }
  const out: Record<string, ConnectionHealth> = {}
  for (const [key, healths] of byKey) {
    const worst = worstHealth(healths)
    // A bank fed by several connections is as fresh as the oldest of them.
    if (worst !== null)
      out[key] = {
        ...worst,
        updatedAt: oldestUpdate(healths.map((h) => h.updatedAt)),
        checkedAt: oldestUpdate(healths.map((h) => h.checkedAt)),
      }
  }
  return out
}
