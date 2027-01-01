import { isoDate } from './month'
import type { Landing } from './occurrence'

/**
 * When in its day a bank transaction happened. The bank writes a bare day as
 * midnight, in UTC or in Brasília, or as the last minute of Brasília's day
 * (some banks, for most of what they send): that is no time at all.
 */
const NO_TIME = /T(?:0[03]:00:00\.000|02:59:\d\d\.\d{3})Z$/

/** The instant as UTC ISO, or null when the bank only knows the day. */
export function knownInstant(value: string | null | undefined): string | null {
  if (!value) return null
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return null
  const iso = at.toISOString()
  return NO_TIME.test(iso) ? null : iso
}

/** `HH:MM` and the day (`YYYY-MM-DD`) of an instant, in `timeZone`. */
function localMoment(at: string, timeZone: string): { day: string; time: string } {
  // sv-SE writes "2026-12-05 14:32".
  const text = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(at))
  return { day: text.slice(0, 10), time: text.slice(11, 16) }
}

/**
 * "14:32" on the user's clock. The day a transaction is on is the bank's
 * (Brasília's), so near midnight the clock may say another one: then it is
 * told, "23:30 do dia 9".
 */
export function momentText(
  occurredAt: string | null | undefined,
  timeZone: string,
  bankDay: string,
): string | null {
  if (!occurredAt) return null
  const { day, time } = localMoment(occurredAt, timeZone)
  return day === bankDay ? time : `${time} do dia ${Number(day.slice(8, 10))}`
}

/** The hour of a landing on the user's clock; null with no time, or when the clock says another day. */
function hourOf(landing: Landing, timeZone: string): number | null {
  const { occurredAt } = landing.entry
  if (!occurredAt) return null
  const { day, time } = localMoment(occurredAt, timeZone)
  return day === isoDate(landing.month, landing.day) ? Number(time.slice(0, 2)) : null
}

/** The landings of a day by the hour they happened (on the user's clock), and those with no time. */
export function byHour(
  landings: readonly Landing[],
  timeZone: string,
): {
  untimed: Landing[]
  /** From the first hour with something to the last, the empty ones between included. */
  hours: { hour: number; landings: Landing[] }[]
} {
  const untimed: Landing[] = []
  const timed = new Map<number, Landing[]>()
  for (const landing of [...landings].sort(byMoment)) {
    const hour = hourOf(landing, timeZone)
    if (hour === null) untimed.push(landing)
    else timed.set(hour, [...(timed.get(hour) ?? []), landing])
  }
  if (timed.size === 0) return { untimed, hours: [] }
  const first = Math.min(...timed.keys())
  const last = Math.max(...timed.keys())
  return {
    untimed,
    hours: Array.from({ length: last - first + 1 }, (_, i) => ({
      hour: first + i,
      landings: timed.get(first + i) ?? [],
    })),
  }
}

/** The hours several days side by side share: from the first with something to the last. */
export function sharedHours(days: readonly (readonly Landing[])[], timeZone: string): number[] {
  const own = days.flatMap((landings) => byHour(landings, timeZone).hours.map(({ hour }) => hour))
  if (own.length === 0) return []
  const first = Math.min(...own)
  return Array.from({ length: Math.max(...own) - first + 1 }, (_, i) => first + i)
}

/** Order within one day: what has no time comes first, the rest as it happened. */
export function byMoment(a: Landing, b: Landing): number {
  const [at, bt] = [a.entry.occurredAt ?? '', b.entry.occurredAt ?? '']
  if (at !== bt) return at < bt ? -1 : 1
  return at === '' ? 0 : (a.entry.bankOrder ?? 0) - (b.entry.bankOrder ?? 0)
}
