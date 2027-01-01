import { z } from 'zod'
import { accountIdsIn, entryMatchesAccounts } from './account-filter'
import { budgetGroupName } from './labels'
import { byMoment } from './moment'
import { addMonths, daysInMonth, type Month } from './month'
import { type Landing } from './occurrence'
import { paymentFor, type OccurrencePayment } from './payments'
import { effectOn, type MonthResult } from './projection'
import type { Account, Bank, BudgetGroup, BudgetGroupKey, Category, Entry } from './types'

/**
 * "Transações": search over OCCURRENCES (landings) with a day range and
 * filters. The database finds the entries in the whole ledger
 * (`ledger_search`); this module decides which of their occurrences match, on
 * those rows and, until they arrive, on the months already on screen.
 */

export type KindFilter = '' | 'income' | 'expense' | 'transfer'

/** "Pago/recebido" filter: every occurrence, only paid ones or only unpaid ones. */
export type StatusFilter = '' | 'paid' | 'unpaid'

export const STATUS_LABELS: Record<Exclude<StatusFilter, ''>, string> = {
  paid: 'Pagos',
  unpaid: 'Não pagos',
}

/** "Origem" filter: everything, only what the bank sent or only what was added by hand. */
export type OriginFilter = '' | 'bank' | 'manual'

export const ORIGIN_LABELS: Record<Exclude<OriginFilter, ''>, string> = {
  bank: 'Do banco',
  manual: 'Manuais',
}

/** `YYYY-MM-DD`, or `''` for an open end. */
export type IsoDayOrEmpty = string

/** Date order of the list: newest first (default, like a bank statement) or oldest first. */
export type SortOrder = 'desc' | 'asc'

export type SearchQuery = {
  text: string
  sort: SortOrder
  /** First day shown (inclusive); `''` = from the ledger's start. */
  from: IsoDayOrEmpty
  /** Last day shown (inclusive); `''` = to the ledger's end. */
  to: IsoDayOrEmpty
  kind: KindFilter
  /** Bank ids to keep; `[]` = every bank. */
  banks: readonly string[]
  /** Account ids to keep (within `banks`); `[]` = every account. */
  accounts: readonly string[]
  /** Empty, {@link NO_CATEGORY}, `g:<group name>` or a category id. */
  category: string
  /** Budget group key; `''` = any budget group. */
  budgetGroup: BudgetGroupKey
  tag: string
  status: StatusFilter
  origin: OriginFilter
}

/** The category filter that keeps what has none. */
export const NO_CATEGORY = 'none'

/** No filter at all: every occurrence, from the start to the end of the ledger. */
export const EMPTY_SEARCH_QUERY: SearchQuery = {
  text: '',
  sort: 'desc',
  from: '',
  to: '',
  kind: '',
  banks: [],
  accounts: [],
  category: '',
  budgetGroup: '',
  tag: '',
  status: '',
  origin: '',
}

/**
 * The query lives in the URL of "Transações" (`?q=luz&de=2027-01-01`): links
 * open the page already filtered, back/forward and shared links work, and the
 * page never depends on what the browser remembered. Names in pt-BR, like the
 * routes.
 */
export const SEARCH_PARAMS = {
  text: 'q',
  sort: 'ordem',
  from: 'de',
  to: 'ate',
  kind: 'tipo',
  banks: 'banco',
  accounts: 'conta',
  category: 'categoria',
  budgetGroup: 'grupo',
  tag: 'tag',
  status: 'status',
  origin: 'origem',
} as const satisfies Record<keyof SearchQuery, string>

const SEARCH_KEYS = [
  'text',
  'sort',
  'from',
  'to',
  'kind',
  'banks',
  'accounts',
  'category',
  'budgetGroup',
  'tag',
  'status',
  'origin',
] as const satisfies readonly (keyof typeof SEARCH_PARAMS)[]

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/** `a,b,c` in the URL; at most 50 ids, each a plain id. */
const idList = z
  .string()
  .max(4000)
  .transform((v) =>
    v
      .split(',')
      .filter((id) => /^[\w-]{1,80}$/.test(id))
      .slice(0, 50),
  )
  .catch([])

const searchQuerySchema = z.object({
  text: z.string().max(120).catch(''),
  sort: z.enum(['asc', 'desc']).catch('desc'),
  from: z.union([z.literal(''), z.string().regex(ISO_DAY)]).catch(''),
  to: z.union([z.literal(''), z.string().regex(ISO_DAY)]).catch(''),
  kind: z.enum(['', 'income', 'expense', 'transfer']).catch(''),
  banks: idList,
  accounts: idList,
  category: z.string().max(120).catch(''),
  budgetGroup: z.union([z.literal(''), z.string().regex(/^[a-z0-9_]{1,40}$/)]).catch(''),
  tag: z.string().max(40).catch(''),
  status: z.enum(['', 'paid', 'unpaid']).catch(''),
  origin: z.enum(['', 'bank', 'manual']).catch(''),
})

/** A period whose end comes before its start ends on its start instead. */
export function orderedRange(query: SearchQuery): SearchQuery {
  return query.from !== '' && query.to !== '' && query.to < query.from
    ? { ...query, to: query.from }
    : query
}

/** The query behind a budget month header: every day of `month`, no other filter. */
export function monthQuery(month: Month): SearchQuery {
  return {
    ...EMPTY_SEARCH_QUERY,
    from: `${month}-01`,
    to: `${month}-${String(daysInMonth(month)).padStart(2, '0')}`,
  }
}

/**
 * The query behind a budget cell: what one budget group planned in `month`
 * (every day of the month, that group only, no other filter).
 */
export function budgetGroupMonthQuery(budgetGroup: BudgetGroupKey, month: Month): SearchQuery {
  return { ...monthQuery(month), budgetGroup }
}

/** Every uncategorized money in of `month`: what may still be income. */
export function unclassifiedMonthQuery(month: Month): SearchQuery {
  return { ...monthQuery(month), kind: 'income', category: NO_CATEGORY }
}

/** The query in a URL; each bad or missing param falls back to "no filter". */
export function parseSearchParams(params: { get(name: string): string | null }): SearchQuery {
  const raw = Object.fromEntries(
    SEARCH_KEYS.map((k) => [k, params.get(SEARCH_PARAMS[k]) ?? EMPTY_SEARCH_QUERY[k]]),
  )
  // An old `?conta=b:<bank>` link is "that bank".
  const legacy = params.get(SEARCH_PARAMS.accounts) ?? ''
  if (legacy.startsWith('b:')) {
    raw.banks = legacy.slice(2)
    raw.accounts = ''
  }
  return orderedRange(searchQuerySchema.parse(raw))
}

/**
 * What the database is asked for: the query without its order (the client
 * sorts), as URL params; `''` = nothing to search for.
 */
export function searchRequestOf(query: SearchQuery): string {
  return searchParamsOf({ ...query, text: query.text.trim(), sort: EMPTY_SEARCH_QUERY.sort })
}

const paramOf = (value: string | readonly string[]) =>
  typeof value === 'string' ? value : value.join(',')

/** URL search string for a query (only what differs from "no filter"; `''` when nothing). */
export function searchParamsOf(query: SearchQuery): string {
  return new URLSearchParams(
    SEARCH_KEYS.filter((k) => paramOf(query[k]) !== paramOf(EMPTY_SEARCH_QUERY[k])).map(
      (k): [string, string] => [SEARCH_PARAMS[k], paramOf(query[k])],
    ),
  ).toString()
}

/** Last month an entry can land in; null when the series never ends. */
function lastMonthOf(entry: Entry): Month | null {
  // One still waiting for the bank counts today, maybe already in the next month.
  const after = (month: Month) => addMonths(month, 1)
  switch (entry.recurrence) {
    case 'none':
      return after(entry.startMonth)
    case 'monthly':
    case 'yearly':
      return entry.endMonth === null ? null : after(entry.endMonth)
  }
}

/** Months a never-ending series is shown ahead of today. */
export const OPEN_SERIES_HORIZON_MONTHS = 12

/**
 * Months "from the start to the end": from the first entry to the last month
 * anything lands in; never-ending series stop {@link OPEN_SERIES_HORIZON_MONTHS}
 * after `today`.
 */
export function ledgerSpan(entries: readonly Entry[], today: Month): { from: Month; to: Month } {
  if (entries.length === 0) return { from: today, to: today }
  let from = today
  let to = today
  for (const entry of entries) {
    if (entry.startMonth < from) from = entry.startMonth
    const last = lastMonthOf(entry) ?? addMonths(today, OPEN_SERIES_HORIZON_MONTHS)
    const end = last < entry.startMonth ? entry.startMonth : last
    if (end > to) to = end
  }
  return { from, to }
}

export type SearchContext = {
  accounts: readonly Pick<Account, 'id' | 'bankId' | 'name' | 'type'>[]
  banks: readonly Pick<Bank, 'id' | 'name'>[]
  categories: readonly Pick<Category, 'id' | 'groupName' | 'name'>[]
  /** Names the budget group chip (unknown keys show `–`). */
  budgetGroups?: readonly BudgetGroup[]
  /** Needed by the status filter (none = nothing paid). */
  payments?: readonly OccurrencePayment[]
}

export type Occurrence = {
  landing: Landing
  /** Signed value in the filtered accounts (or the signed amount without an account filter). */
  valueCents: number
}

/** Signed value of a landing: in `ids` when filtered; otherwise its signed amount, transfer 0. */
export function occurrenceValue(landing: Landing, ids: readonly string[] | null): number {
  if (ids !== null) return ids.reduce((sum, id) => sum + effectOn(landing, id), 0)
  return landing.entry.kind === 'transfer' ? 0 : landing.amountCents
}

function categoryOf(categoryId: string | null, ctx: SearchContext) {
  return ctx.categories.find((c) => c.id === categoryId)
}

/** Text compared loosely: case and accents ignored ("acucar" finds "Açúcar"). */
export function searchKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR')
}

/** One word of a search, and the amounts it can stand for (null = not a value). */
export type SearchWord = {
  /** As a {@link searchKey}. */
  text: string
  /** Magnitudes in cents, both ends included. */
  cents: { from: number; to: number } | null
}

/** `150`, `1.234`, `1.234,5`, `1234,56` or `1234.56`; the sign is ignored. */
const VALUE = /^[-+−]?(\d{1,3}(?:\.\d{3})+|\d{1,12})(?:[.,](\d{1,2}))?$/

/** The amounts that start as typed: `150` = 150,00 to 150,99; `150,5` = 150,50 to 150,59. */
function centsOf(word: string): SearchWord['cents'] {
  const [, whole, decimals = ''] = VALUE.exec(word) ?? []
  if (whole === undefined) return null
  const step = 10 ** (2 - decimals.length)
  const from = Number(whole.replaceAll('.', '') + decimals) * step
  return { from, to: from + step - 1 }
}

/** The words a search text asks for; `R$ 150` is one, the value. */
export function searchWords(text: string): SearchWord[] {
  return searchKey(text)
    .replace(/r\$\s*(?=\d)/g, '')
    .split(/\s+/)
    .filter((word) => word !== '')
    .map((word) => ({ text: word, cents: centsOf(word) }))
}

/**
 * Every word, in any order, somewhere in what the entry says: description,
 * category, tags and, on a bank entry, the merchant, the transfer's other side
 * and the bank's own description; or, for a value, the amount of this
 * occurrence. `ledger_search` reads the same texts.
 */
function matchesText(
  { entry, amountCents }: Landing,
  words: readonly SearchWord[],
  ctx: SearchContext,
): boolean {
  if (words.length === 0) return true
  const said = searchKey(
    [
      entry.description,
      entry.merchantName,
      entry.counterpartyName,
      entry.counterpartyDocument,
      entry.bankDescription,
      categoryOf(entry.categoryId, ctx)?.name,
      ...entry.tags,
    ]
      .filter((value) => typeof value === 'string')
      .join(' '),
  )
  const amount = Math.abs(amountCents)
  return words.every(
    ({ text, cents }) =>
      said.includes(text) || (cents !== null && amount >= cents.from && amount <= cents.to),
  )
}

function matchesCategory(categoryId: string | null, filter: string, ctx: SearchContext): boolean {
  if (filter === '') return true
  if (filter === NO_CATEGORY) return categoryId === null
  if (filter.startsWith('g:')) return categoryOf(categoryId, ctx)?.groupName === filter.slice(2)
  return categoryId === filter
}

function categoryFilterLabel(filter: string, ctx: SearchContext): string {
  if (filter === NO_CATEGORY) return 'Sem categoria'
  if (filter.startsWith('g:')) return filter.slice(2)
  return categoryOf(filter, ctx)?.name ?? '–'
}

/** The query's test for one occurrence (dates aside), read once for a whole list. */
export function matcherOf(query: SearchQuery, ctx: SearchContext): (landing: Landing) => boolean {
  const words = searchWords(query.text)
  const ids = searchAccountIds(query, ctx.accounts)
  return (landing) => {
    const { entry } = landing
    return (
      matchesText(landing, words, ctx) &&
      (query.kind === '' || entry.kind === query.kind) &&
      entryMatchesAccounts(entry, ids) &&
      matchesCategory(entry.categoryId, query.category, ctx) &&
      (query.budgetGroup === '' || entry.budgetGroup === query.budgetGroup) &&
      (query.tag === '' || entry.tags.includes(query.tag)) &&
      (query.origin === '' || entry.fromBank === (query.origin === 'bank')) &&
      matchesStatus(landing, query.status, ctx)
    )
  }
}

function matchesStatus(landing: Landing, status: StatusFilter, ctx: SearchContext): boolean {
  if (status === '') return true
  const paid = paymentFor(landing, ctx.payments ?? []) !== undefined
  return status === 'paid' ? paid : !paid
}

/** Accounts the query covers; null = no restriction at all. */
export function searchAccountIds(
  query: Pick<SearchQuery, 'banks' | 'accounts'>,
  accounts: SearchContext['accounts'],
): string[] | null {
  return accountIdsIn(query, accounts)
}

/** `YYYY-MM-DD` the landing moves money on. */
export function landingDay(landing: Pick<Landing, 'month' | 'day'>): string {
  return `${landing.month}-${String(landing.day).padStart(2, '0')}`
}

/** Occurrences that match the query in its date order (same-day ones keep the projection's order). */
export function searchOccurrences(
  months: readonly MonthResult[],
  query: SearchQuery,
  ctx: SearchContext,
): Occurrence[] {
  const ids = searchAccountIds(query, ctx.accounts)
  const matches = matcherOf(query, ctx)
  const fromMonth = query.from.slice(0, 7)
  const toMonth = query.to.slice(0, 7)
  return (
    months
      .filter(
        (m) => (fromMonth === '' || m.month >= fromMonth) && (toMonth === '' || m.month <= toMonth),
      )
      .flatMap((m) => m.landings)
      .filter((landing) => {
        const day = landingDay(landing)
        return (query.from === '' || day >= query.from) && (query.to === '' || day <= query.to)
      })
      .filter((landing) => matches(landing))
      .map((landing) => ({ landing, valueCents: occurrenceValue(landing, ids) }))
      // Stable sort: same-day occurrences without a time keep the projection's order.
      .sort((a, b) => {
        const order =
          landingDay(a.landing).localeCompare(landingDay(b.landing)) ||
          byMoment(a.landing, b.landing)
        return query.sort === 'asc' ? order : -order
      })
  )
}

export type ActiveFilter = {
  key:
    | 'text'
    | 'kind'
    | 'banks'
    | 'accounts'
    | 'category'
    | 'budgetGroup'
    | 'tag'
    | 'status'
    | 'origin'
  label: string
}

/** `Itaú`, or `3 bancos`. */
function namesOf(
  ids: readonly string[],
  named: readonly { id: string; name: string }[],
  plural: string,
): string {
  if (ids.length > 1) return `${ids.length} ${plural}`
  return named.find((n) => n.id === ids[0])?.name ?? '–'
}

/** Chips of the filters in use. */
export function activeFilters(query: SearchQuery, ctx: SearchContext): ActiveFilter[] {
  const out: ActiveFilter[] = []
  if (query.text !== '') out.push({ key: 'text', label: `"${query.text}"` })
  if (query.kind !== '') {
    out.push({
      key: 'kind',
      label: { income: 'Entradas', expense: 'Saídas', transfer: 'Transferências' }[query.kind],
    })
  }
  if (query.banks.length > 0)
    out.push({ key: 'banks', label: namesOf(query.banks, ctx.banks, 'bancos') })
  if (query.accounts.length > 0)
    out.push({ key: 'accounts', label: namesOf(query.accounts, ctx.accounts, 'contas') })
  if (query.category !== '') {
    out.push({
      key: 'category',
      label: categoryFilterLabel(query.category, ctx),
    })
  }
  if (query.budgetGroup !== '')
    out.push({
      key: 'budgetGroup',
      label: budgetGroupName(query.budgetGroup, ctx.budgetGroups ?? []),
    })
  if (query.tag !== '') out.push({ key: 'tag', label: `#${query.tag}` })
  if (query.status !== '') out.push({ key: 'status', label: STATUS_LABELS[query.status] })
  if (query.origin !== '') out.push({ key: 'origin', label: ORIGIN_LABELS[query.origin] })
  return out
}

/** Whether one occurrence passes the query's filters (dates aside): the calendar's filter. */
export function landingMatches(landing: Landing, query: SearchQuery, ctx: SearchContext): boolean {
  return matcherOf(query, ctx)(landing)
}

/** Which accounts a balance covers: the dashboard's filters. */
export type AccountsQuery = Pick<SearchQuery, 'banks' | 'accounts'>

/**
 * The dashboard's filters in a URL query: accounts only, a balance has no
 * category or status. Banks and accounts not in the ledger are dropped (the
 * URL of another space would read as an empty wallet).
 */
export function parseAccountsQuery(
  search: string,
  ledger: { banks: readonly Pick<Bank, 'id'>[]; accounts: readonly Pick<Account, 'id'>[] },
): SearchQuery {
  const { banks, accounts } = parseSearchParams(new URLSearchParams(search))
  return {
    ...EMPTY_SEARCH_QUERY,
    banks: banks.filter((id) => ledger.banks.some((b) => b.id === id)),
    accounts: accounts.filter((id) => ledger.accounts.some((a) => a.id === id)),
  }
}

/** The filters the calendar keeps in its URL: no text, order or period (the calendar picks the dates). */
export function calendarFilterParams(query: SearchQuery): string {
  return searchParamsOf({
    ...query,
    text: '',
    sort: EMPTY_SEARCH_QUERY.sort,
    from: '',
    to: '',
  })
}

/**
 * What fits a short list (the ⌘K palette): everything up to `today` and, after
 * it, only the next occurrence of each entry, so a
 * monthly bill does not bury the rest under a year of itself. Keeps the order.
 */
export function withNextOnly(occurrences: readonly Occurrence[], today: string): Occurrence[] {
  const near = upToNext([{ landings: occurrences.map((o) => o.landing) }], today)
  return occurrences.filter((o) => near(o.landing))
}

/**
 * The same in months already in order: whether a landing is up to `today` or
 * the next of its entry.
 */
function upToNext(
  results: readonly { landings: readonly Landing[] }[],
  today: string,
): (landing: Landing) => boolean {
  const next = new Map<string, string>()
  for (const { landings } of results) {
    for (const landing of landings) {
      const day = landingDay(landing)
      const known = next.get(landing.entry.id)
      if (day > today && (known === undefined || day < known)) next.set(landing.entry.id, day)
    }
  }
  return (landing) => {
    const day = landingDay(landing)
    return day <= today || next.get(landing.entry.id) === day
  }
}

/** Of the ⌘K palette's few results, how many the days ahead may always take. */
const QUICK_AHEAD = 2

/**
 * A quick search's few results (the ⌘K palette), newest first like the list:
 * the soonest ones ahead ({@link withNextOnly}) and the latest up to today;
 * `limit` in all, either side taking what the other leaves.
 */
export function quickResults(
  occurrences: readonly Occurrence[],
  today: string,
  limit: number,
): Occurrence[] {
  const newestFirst = withNextOnly(occurrences, today).sort(
    (a, b) =>
      landingDay(b.landing).localeCompare(landingDay(a.landing)) || byMoment(b.landing, a.landing),
  )
  const past = newestFirst.filter((o) => landingDay(o.landing) <= today)
  const ahead = newestFirst.filter((o) => landingDay(o.landing) > today)
  const room = Math.min(ahead.length, Math.max(QUICK_AHEAD, limit - past.length))
  return [...ahead.slice(ahead.length - room), ...past].slice(0, limit)
}
