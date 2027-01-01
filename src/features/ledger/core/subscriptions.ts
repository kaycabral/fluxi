import { addMonths, type Month } from './month'
import type { Landing } from './occurrence'
import { landingDate } from './payments'
import type { Entry } from './types'
import { projectWindow, type LedgerData } from './view'

/**
 * "Assinaturas": the services one can cancel. Not another thing than what
 * repeats: the same monthly or yearly entry, with a flag the user sets (or the
 * sync, when it detects one). Its name or category never decide it here.
 */

/** Who said it repeats. */
export function originLabel(entry: Pick<Entry, 'repeatSource'>): string {
  if (entry.repeatSource === 'detected') return 'Detectada'
  return entry.repeatSource === 'marked' ? 'Marcada por você' : 'Cadastrada por você'
}

export type Subscription = { entry: Entry } & (
  | {
      /** The next charge, as the calendar shows it. */
      next: Landing
      until: null
    }
  /** Over: its last month. */
  | { next: null; until: Month }
)

export type Subscriptions = {
  /** By the next charge; then the ones that are over, the latest first. */
  items: Subscription[]
  /** What the running ones add up to in a month (a yearly one counts a twelfth); a magnitude. */
  monthlyCents: number
}

/** How far ahead the next one is looked for: a yearly one, whatever its month. */
const MONTHS_AHEAD = 12

const isSubscription = (entry: Entry): boolean =>
  entry.subscription === true && entry.kind === 'expense' && entry.recurrence !== 'none'

function monthlyShare({ entry, amountCents }: Landing): number {
  return amountCents / (entry.repeatEvery * (entry.recurrence === 'yearly' ? 12 : 1))
}

const byName = (a: Entry, b: Entry) => a.description.localeCompare(b.description, 'pt-BR')

export function subscriptionsOf(data: LedgerData, today: string): Subscriptions {
  const month = today.slice(0, 7)
  const next = new Map<string, Landing>()
  for (const { landings } of projectWindow(data, month, addMonths(month, MONTHS_AHEAD))) {
    for (const landing of landings.filter((l) => isSubscription(l.entry))) {
      const date = landingDate(landing)
      const before = next.get(landing.entry.id)
      if (
        (date < today && landing.dueOn === undefined) ||
        (before !== undefined && landingDate(before) <= date)
      )
        continue
      next.set(landing.entry.id, landing)
    }
  }
  const running = [...next.values()].sort(
    (a, b) => landingDate(a).localeCompare(landingDate(b)) || byName(a.entry, b.entry),
  )
  const over = data.entries
    .flatMap((entry) =>
      isSubscription(entry) && entry.endMonth !== null && !next.has(entry.id)
        ? [{ entry, until: entry.endMonth }]
        : [],
    )
    .sort((a, b) => b.until.localeCompare(a.until) || byName(a.entry, b.entry))
  return {
    items: [
      ...running.map((landing) => ({ entry: landing.entry, next: landing, until: null })),
      ...over.map(({ entry, until }) => ({ entry, next: null, until })),
    ],
    monthlyCents: Math.round(
      Math.abs(running.reduce((sum, landing) => sum + monthlyShare(landing), 0)),
    ),
  }
}
