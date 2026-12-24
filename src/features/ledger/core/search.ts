import { z } from 'zod'
import { accountIdsIn, entryMatchesAccounts } from './account-filter'
import { accountIdsInBucket, type MoneyBucket } from './bucket'
import { budgetGroupName } from './labels'
import { addMonths, daysInMonth, type Month } from './month'
import { installmentCount, type Landing } from './occurrence'
import { paymentFor, type OccurrencePayment } from './payments'
import { effectOn, type MonthResult } from './projection'
import type { Account, Bank, BudgetGroup, BudgetGroupKey, Category, Entry } from './types'

/**
 * "Transações": search over OCCURRENCES (landings), oldest first, with a
 * day range and filters. The whole ledger is loaded once and filtered on the
 * client, so searching never hits the database.
 */

export type KindFilter = '' | 'income' | 'expense' | 'transfer'

/** "Pago/recebido" filter: every occurrence, only paid ones or only unpaid ones. */
export type StatusFilter = '' | 'paid' | 'unpaid'

export const STATUS_LABELS: Record<Exclude<StatusFilter, ''>, string> = {
  paid: 'Pagos',
  unpaid: 'Não pagos',
}

/** "Dinheiro" filter: every account, only available money or only benefits. */
export type MoneyFilter = '' | MoneyBucket

export const MONEY_LABELS: Record<Exclude<MoneyFilter, ''>, string> = {
  available: 'Disponível',
  benefit: 'Benefícios',
}

/** `YYYY-MM-DD`, or `''` for an open end. */
export type IsoDayOrEmpty = string

/** Date order of the list: newest first (default, like a bank statement) or oldest first. */
export type SortOrder = 'desc' | 'asc'

export const SORT_LABELS: Record<SortOrder, string> = {
  desc: 'Mais recentes primeiro',
  asc: 'Mais antigas primeiro',
}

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
  /** Empty, `g:<group name>` or a category id. */
  category: string
  /** Budget group key; `''` = any budget group. */
  budgetGroup: BudgetGroupKey
  tag: string
  status: StatusFilter
  money: MoneyFilter
  /** Without a period, the list stops today: `proximas` shows what comes after it. */
  when: '' | 'proximas'
}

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
  money: '',
  when: '',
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
  money: 'dinheiro',
  when: 'ver',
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
  'money',
  'when',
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
  money: z.enum(['', 'available', 'benefit']).catch(''),
  when: z.enum(['', 'proximas']).catch(''),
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
  // A `nextMonth` part lands one month after its occurrence.
  const after = (month: Month) => addMonths(month, 1)
  switch (entry.recurrence) {
    case 'none':
      return after(entry.startMonth)
    case 'installments':
      return after(addMonths(entry.startMonth, Math.max(installmentCount(entry) - 1, 0)))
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

/** The description or, on a bank entry, the merchant or the transfer's other side. */
function matchesText(entry: Entry, text: string): boolean {
  const needle = searchKey(text.trim())
  if (needle === '') return true
  return [entry.description, entry.merchantName ?? '', entry.counterpartyName ?? ''].some((value) =>
    searchKey(value).includes(needle),
  )
}

function matchesCategory(categoryId: string | null, filter: string, ctx: SearchContext): boolean {
  if (filter === '') return true
  if (filter.startsWith('g:')) return categoryOf(categoryId, ctx)?.groupName === filter.slice(2)
  return categoryId === filter
}

function matches(
  landing: Landing,
  query: SearchQuery,
  ids: string[] | null,
  ctx: SearchContext,
): boolean {
  const { entry } = landing
  return (
    matchesText(entry, query.text) &&
    (query.kind === '' || entry.kind === query.kind) &&
    entryMatchesAccounts(entry, ids) &&
    matchesCategory(entry.categoryId, query.category, ctx) &&
    (query.budgetGroup === '' || entry.budgetGroup === query.budgetGroup) &&
    (query.tag === '' || entry.tags.includes(query.tag)) &&
    matchesStatus(landing, query.status, ctx)
  )
}

function matchesStatus(landing: Landing, status: StatusFilter, ctx: SearchContext): boolean {
  if (status === '') return true
  const paid = paymentFor(landing, ctx.payments ?? []) !== undefined
  return status === 'paid' ? paid : !paid
}

/**
 * Accounts the query covers: the account filter narrowed to the "Dinheiro"
 * bucket; null = no restriction at all.
 */
export function searchAccountIds(
  query: Pick<SearchQuery, 'banks' | 'accounts' | 'money'>,
  accounts: SearchContext['accounts'],
): string[] | null {
  const ids = accountIdsIn(query, accounts)
  if (query.money === '') return ids
  const inBucket = accountIdsInBucket(accounts, query.money)
  return ids === null ? inBucket : ids.filter((id) => inBucket.includes(id))
}

/** `YYYY-MM-DD` the landing moves money on. */
export function landingDay(landing: Pick<Landing, 'month' | 'day'>): string {
  return `${landing.month}-${String(landing.day).padStart(2, '0')}`
}

/**
 * Months to project for a query: the ledger's span, stretched to cover the
 * chosen days (any date, past or future); an open end past the span goes
 * {@link OPEN_SERIES_HORIZON_MONTHS} beyond the start.
 */
export function searchWindow(
  span: { from: Month; to: Month },
  query: Pick<SearchQuery, 'from' | 'to'>,
): { from: Month; to: Month } {
  const fromMonth = query.from.slice(0, 7)
  const toMonth = query.to.slice(0, 7)
  const from = fromMonth !== '' && fromMonth < span.from ? fromMonth : span.from
  const openTo =
    fromMonth !== '' && fromMonth > span.to
      ? addMonths(fromMonth, OPEN_SERIES_HORIZON_MONTHS)
      : span.to
  const to = toMonth !== '' && toMonth > span.to ? toMonth : openTo
  return { from, to }
}

/** Occurrences that match the query in its date order (same-day ones keep the projection's order). */
export function searchOccurrences(
  months: readonly MonthResult[],
  query: SearchQuery,
  ctx: SearchContext,
): Occurrence[] {
  const ids = searchAccountIds(query, ctx.accounts)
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
      .filter((landing) => matches(landing, query, ids, ctx))
      .map((landing) => ({ landing, valueCents: occurrenceValue(landing, ids) }))
      // Stable sort: same-day occurrences keep the projection's order.
      .sort((a, b) => {
        const order = landingDay(a.landing).localeCompare(landingDay(b.landing))
        return query.sort === 'asc' ? order : -order
      })
  )
}

/**
 * A list without a period, cut at today: up to it in the query's order, and
 * what comes after it soonest first, like a statement and its upcoming items.
 */
export function splitAtToday(
  occurrences: readonly Occurrence[],
  today: string,
): { past: Occurrence[]; ahead: Occurrence[] } {
  const past: Occurrence[] = []
  const ahead: Occurrence[] = []
  for (const o of occurrences) (landingDay(o.landing) <= today ? past : ahead).push(o)
  ahead.sort((a, b) => landingDay(a.landing).localeCompare(landingDay(b.landing)))
  return { past, ahead }
}

export type ActiveFilter = {
  key:
    | 'text'
    | 'sort'
    | 'period'
    | 'kind'
    | 'banks'
    | 'accounts'
    | 'category'
    | 'budgetGroup'
    | 'tag'
    | 'status'
    | 'money'
  label: string
}

/** `2026-12-05` → `05/12/26`. */
function dayLabel(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
}

function periodLabel(from: string, to: string): string {
  if (from !== '' && to !== '')
    return from === to ? dayLabel(from) : `${dayLabel(from)} a ${dayLabel(to)}`
  return from !== '' ? `Desde ${dayLabel(from)}` : `Até ${dayLabel(to)}`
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
  if (query.sort !== EMPTY_SEARCH_QUERY.sort)
    out.push({ key: 'sort', label: SORT_LABELS[query.sort] })
  if (query.from !== '' || query.to !== '') {
    out.push({ key: 'period', label: periodLabel(query.from, query.to) })
  }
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
      label: query.category.startsWith('g:')
        ? query.category.slice(2)
        : (categoryOf(query.category, ctx)?.name ?? '–'),
    })
  }
  if (query.budgetGroup !== '')
    out.push({
      key: 'budgetGroup',
      label: budgetGroupName(query.budgetGroup, ctx.budgetGroups ?? []),
    })
  if (query.tag !== '') out.push({ key: 'tag', label: `#${query.tag}` })
  if (query.status !== '') out.push({ key: 'status', label: STATUS_LABELS[query.status] })
  if (query.money !== '') out.push({ key: 'money', label: MONEY_LABELS[query.money] })
  return out
}

/** First and last day anything lands on within `span`; null for an empty ledger. */
export function landingBounds(
  months: readonly MonthResult[],
  span: { from: Month; to: Month },
): { first: string; last: string } | null {
  let first: string | null = null
  let last: string | null = null
  for (const m of months) {
    if (m.month < span.from || m.month > span.to) continue
    for (const landing of m.landings) {
      const day = landingDay(landing)
      if (first === null || day < first) first = day
      if (last === null || day > last) last = day
    }
  }
  return first === null || last === null ? null : { first, last }
}

/**
 * Bounds of the date pickers: whole years from the first to the last year with
 * an occurrence (no empty years in the year select); this year when empty.
 */
export function pickerRange(
  bounds: { first: string; last: string } | null,
  today: string,
): { min: string; max: string } {
  return {
    min: `${(bounds?.first ?? today).slice(0, 4)}-01-01`,
    max: `${(bounds?.last ?? today).slice(0, 4)}-12-31`,
  }
}

export type PeriodPreset = {
  key: 'this_month' | 'last_month' | 'last_3_months' | 'this_year'
  label: string
  from: string
  to: string
}

/** Quick periods of the filters menu, relative to `today` (`YYYY-MM-DD`). */
export function periodPresets(today: string): PeriodPreset[] {
  const month: Month = today.slice(0, 7)
  const lastDay = (m: Month) => `${m}-${String(daysInMonth(m)).padStart(2, '0')}`
  const previous = addMonths(month, -1)
  const year = today.slice(0, 4)
  return [
    { key: 'this_month', label: 'Este mês', from: `${month}-01`, to: lastDay(month) },
    { key: 'last_month', label: 'Mês passado', from: `${previous}-01`, to: lastDay(previous) },
    {
      key: 'last_3_months',
      label: 'Últimos 3 meses',
      from: `${addMonths(month, -2)}-01`,
      to: lastDay(month),
    },
    { key: 'this_year', label: 'Este ano', from: `${year}-01-01`, to: `${year}-12-31` },
  ]
}

/** Whether one occurrence passes the query's filters (dates aside): the calendar's filter. */
export function landingMatches(landing: Landing, query: SearchQuery, ctx: SearchContext): boolean {
  return matches(landing, query, searchAccountIds(query, ctx.accounts), ctx)
}

/** Which accounts a balance covers: the dashboard's filters. */
export type AccountsQuery = Pick<SearchQuery, 'banks' | 'accounts' | 'money'>

/**
 * The dashboard's filters in a URL query: accounts only, a balance has no
 * category or status. Banks and accounts not in the ledger are dropped (the
 * URL of another space would read as an empty wallet).
 */
export function parseAccountsQuery(
  search: string,
  ledger: { banks: readonly Pick<Bank, 'id'>[]; accounts: readonly Pick<Account, 'id'>[] },
): SearchQuery {
  const { banks, accounts, money } = parseSearchParams(new URLSearchParams(search))
  return {
    ...EMPTY_SEARCH_QUERY,
    banks: banks.filter((id) => ledger.banks.some((b) => b.id === id)),
    accounts: accounts.filter((id) => ledger.accounts.some((a) => a.id === id)),
    money,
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
    when: '',
  })
}

/**
 * A quick search's few results (the ⌘K palette): the latest up to today first,
 * newest first, then the next ones ahead, soonest first; `limit` in all.
 */
export function quickResults(
  occurrences: readonly Occurrence[],
  today: string,
  limit: number,
): Occurrence[] {
  const past = occurrences
    .filter((o) => landingDay(o.landing) <= today)
    .sort((a, b) => landingDay(b.landing).localeCompare(landingDay(a.landing)))
  const ahead = occurrences
    .filter((o) => landingDay(o.landing) > today)
    .sort((a, b) => landingDay(a.landing).localeCompare(landingDay(b.landing)))
  return [...past, ...ahead].slice(0, limit)
}
