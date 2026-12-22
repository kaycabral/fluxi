import { z } from 'zod'

/**
 * Pure mapping of Pluggy API payloads (accounts-list, transactions-list-by-
 * cursor, items-retrieve) onto bank-feed rows. Only the fields the feed keeps
 * are parsed. Documents never leave this module: of holders only the kind and
 * a company's keyed hash do, of a transaction's other party only the names and
 * the keyed {@link partyKeyOf}; of the account number only the last 4 digits
 * ({@link numberHintOf}).
 */

export const PLUGGY_SOURCE = 'pluggy'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/)

export const pluggyItemSchema = z.object({
  id: z.string(),
  status: z.string(),
  executionStatus: z.string().nullish(),
  lastUpdatedAt: z.string().nullish(),
  nextAutoSyncAt: z.string().nullish(),
  consentExpiresAt: z.string().nullish(),
  /** Only the code is parsed: the message may carry the institution's own text. */
  error: z.object({ code: z.string().nullish() }).nullish(),
  connector: z
    .object({
      name: z.string(),
      health: z.object({ status: z.string().nullish() }).nullish(),
    })
    .nullish(),
})
export type PluggyItem = z.infer<typeof pluggyItemSchema>

/** What `bank_feed_items` keeps of an item's health (codes and dates only). */
export type ItemStatusRow = {
  itemStatus: string
  executionStatus: string | null
  errorCode: string | null
  lastUpdatedAt: string | null
  nextSyncAt: string | null
  consentExpiresAt: string | null
  institutionHealth: string | null
}

const code = (value: string | null | undefined, max: number): string | null => {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed.slice(0, max)
}

const instant = (value: string | null | undefined): string | null =>
  value && !Number.isNaN(Date.parse(value)) ? value : null

export function itemStatusOf(item: PluggyItem): ItemStatusRow {
  return {
    itemStatus: code(item.status, 40) ?? 'UNKNOWN',
    executionStatus: code(item.executionStatus, 60),
    errorCode: code(item.error?.code, 60),
    lastUpdatedAt: instant(item.lastUpdatedAt),
    nextSyncAt: instant(item.nextAutoSyncAt),
    consentExpiresAt: instant(item.consentExpiresAt),
    institutionHealth: code(item.connector?.health?.status, 20),
  }
}

export const pluggyAccountSchema = z.object({
  id: z.string(),
  itemId: z.string(),
  type: z.enum(['BANK', 'CREDIT']),
  subtype: z.string(),
  name: z.string(),
  marketingName: z.string().nullish(),
  /** Bank account `agency/number-digit`, or a card's masked last digits. Only a hint is kept. */
  number: z.string().nullish(),
  balance: z.number(),
  currencyCode: z.string(),
  /** Cards only: `ACTIVE`, `BLOCKED` or `CANCELLED` (bank accounts have no such flag). */
  creditData: z.object({ status: z.string().nullish() }).nullish(),
  /**
   * The holder's document (CPF or CNPJ, possibly punctuated or masked). Read
   * only to derive {@link holderTypeOf} / the company's holder key; never stored.
   */
  taxNumber: z.string().nullish(),
  /** The holder's name. Only a company's is kept, as a space-name suggestion. */
  owner: z.string().nullish(),
})
export type PluggyAccount = z.infer<typeof pluggyAccountSchema>

/** A participant's document; only to derive the party key, never stored. */
const documentSchema = z.object({ value: z.string().nullish() }).nullish()

export const pluggyTransactionSchema = z.object({
  id: z.string(),
  accountId: z.string(),
  description: z.string(),
  amount: z.number(),
  amountInAccountCurrency: z.number().nullish(),
  date: isoDate,
  type: z.enum(['DEBIT', 'CREDIT']),
  status: z.enum(['POSTED', 'PENDING']).nullish(),
  category: z.string().nullish(),
  /** Open Finance operation (e.g. `PIX`, `TED`, `PAGAMENTO_FATURA`), when the institution reports it. */
  operationType: z.string().nullish(),
  creditCardMetadata: z
    .object({
      installmentNumber: z.number().nullish(),
      totalInstallments: z.number().nullish(),
      billForecastDate: z.string().nullish(),
    })
    .nullish(),
  /** Merchant Pluggy extracted from the transaction (card purchases, mostly). */
  merchant: z
    .object({
      name: z.string().nullish(),
      businessName: z.string().nullish(),
      category: z.string().nullish(),
      /** Only to derive the party key ({@link partyDocumentOf}); never stored. */
      cnpj: z.string().nullish(),
    })
    .nullish(),
  /**
   * Transfer details (Pix, TED, boleto). Only each side's `name` is parsed:
   * documents and account numbers never leave this module.
   */
  paymentData: z
    .object({
      payer: z.object({ name: z.string().nullish(), documentNumber: documentSchema }).nullish(),
      receiver: z.object({ name: z.string().nullish(), documentNumber: documentSchema }).nullish(),
    })
    .nullish(),
})
export type PluggyTransaction = z.infer<typeof pluggyTransactionSchema>

/**
 * `GET /identity?itemId=…`: of the whole identity only these two fields are
 * parsed (zod drops the rest: documents, addresses, phones, partners…).
 */
export const pluggyIdentitySchema = z.object({
  companyName: z.string().nullish(),
  documentType: z.string().nullish(),
})
export type PluggyIdentity = z.infer<typeof pluggyIdentitySchema>

export const HOLDER_TYPES = ['person', 'company'] as const
export type HolderType = (typeof HOLDER_TYPES)[number]

/**
 * Who holds an account, from its document's digit count: 11 = CPF (person),
 * 14 = CNPJ (company). Punctuation is ignored; a masked document (`***.123.***-**`)
 * or anything else → null (unknown).
 */
export function holderTypeOf(taxNumber: string | null | undefined): HolderType | null {
  if (!taxNumber || /[*xX•]/.test(taxNumber)) return null
  const digits = taxNumber.replace(/\D/g, '')
  if (digits.length === 11) return 'person'
  if (digits.length === 14) return 'company'
  return null
}

/** The CNPJ digits of a company holder, else null (a person's CPF is never used). */
export function companyDocumentOf(taxNumber: string | null | undefined): string | null {
  return holderTypeOf(taxNumber) === 'company' ? (taxNumber ?? '').replace(/\D/g, '') : null
}

/**
 * `holder_key`: HMAC-SHA256 (hex) of a company's CNPJ digits under the
 * `FLUXI_HOLDER_KEY_SECRET`. Tells "same company" apart without storing the
 * CNPJ. Web Crypto only (Deno and Node).
 */
export async function holderKeyOf(cnpjDigits: string, secret: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(cnpjDigits)))
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A trimmed, length-capped space name, or null when blank. */
export function spaceNameOf(value: string | null | undefined): string | null {
  const name = value?.replace(/\s+/g, ' ').trim() ?? ''
  return name === '' ? null : name.slice(0, 40).trim()
}

export const transactionsPageSchema = z.object({
  results: z.array(z.unknown()),
  next: z.string().nullable(),
})

/** Statuses after which the item's data is final for this sync. */
const READY_STATUSES = new Set(['UPDATED'])

export type ItemReadiness = { ready: boolean; reason: string }

export function itemReadiness(item: PluggyItem): ItemReadiness {
  if (READY_STATUSES.has(item.status)) return { ready: true, reason: item.status }
  const detail = item.executionStatus ? ` (${item.executionStatus})` : ''
  return { ready: false, reason: `${item.status}${detail}` }
}

/**
 * Open Finance serves a rolling 12-month window (Resolução Conjunta nº 1).
 * The feed only trusts "missing = removed" a few days inside it, so a row at
 * the window's edge is never deleted just because it rolled out.
 */
export const COVERED_DAYS = 360

export function coveredFrom(today: string, days: number = COVERED_DAYS): string {
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

/**
 * Every sync but the weekly full one re-reads only this many days: what
 * changes between two syncs (new, pending that settled under a new id, card
 * purchases posted at the bill's close) is recent; a reversal of an older
 * purchase arrives as a new transaction dated today.
 */
export const RECENT_DAYS = 35

/**
 * The window a sync reads: the whole Open Finance window on Sundays (it
 * reconciles anything older and re-reads history after a parsing change),
 * the recent days otherwise and always for the on-demand refresh.
 * `undefined` = the whole window ({@link COVERED_DAYS}).
 */
export function syncWindowDays(today: string, refresh: boolean): number | undefined {
  const sunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0
  return sunday && !refresh ? undefined : RECENT_DAYS
}

export const toCents = (value: number): number => Math.round(Math.abs(value) * 100)

export type FeedAccountRow = {
  externalId: string
  itemId: string
  institution: string
  name: string
  type: string
  subtype: string
  balanceCents: number
  /** Last 4 digits of the account / card number, to tell accounts apart ("••4821"). */
  numberHint: string | null
  /** A card's status as Pluggy reports it; null for bank accounts or when unknown. */
  cardStatus: CardStatus | null
  /** Holder kind from the account's document; the document itself is dropped. */
  holderType: HolderType | null
  /** HMAC of a company holder's CNPJ ({@link holderKeyOf}); null for persons or without the secret. */
  holderKey: string | null
}

export const CARD_STATUSES = ['active', 'blocked', 'cancelled'] as const
export type CardStatus = (typeof CARD_STATUSES)[number]

/** Pluggy's `creditData.status` (`ACTIVE`/`BLOCKED`/`CANCELLED`) → the stored card status. */
export function cardStatusOf(status: string | null | undefined): CardStatus | null {
  const value = status?.trim().toLowerCase()
  return CARD_STATUSES.find((s) => s === value) ?? null
}

/**
 * The last 4 digits of a Pluggy account `number`, never more. A bank account
 * comes as `agency/number-digit` (the agency is dropped, the check digit
 * counts as the last digit, separators are ignored); a card is already masked
 * to its last digits. Fewer than 4 digits → null.
 */
export function numberHintOf(number: string | null | undefined): string | null {
  if (!number) return null
  const account = number.slice(number.lastIndexOf('/') + 1)
  const digits = account.replace(/\D/g, '')
  return digits.length >= 4 ? digits.slice(-4) : null
}

export function toFeedAccount(
  account: PluggyAccount,
  institution: string,
  holderKey: string | null = null,
): FeedAccountRow {
  const holderType = holderTypeOf(account.taxNumber)
  // Pluggy reports both a checking balance and a card's open bill as positive.
  const sign = account.balance < 0 ? -1 : 1
  return {
    externalId: account.id,
    itemId: account.itemId,
    institution,
    name: account.marketingName?.trim() || account.name,
    type: account.type,
    subtype: account.subtype,
    balanceCents: sign * toCents(account.balance),
    numberHint: numberHintOf(account.number),
    cardStatus: account.type === 'CREDIT' ? cardStatusOf(account.creditData?.status) : null,
    holderType,
    holderKey: holderType === 'company' ? holderKey : null,
  }
}

export type FeedTransactionRow = {
  externalId: string
  date: string
  amountCents: number
  description: string
  status: 'POSTED' | 'PENDING'
  category: string | null
  operationType: string | null
  installmentNumber: number | null
  totalInstallments: number | null
  billMonth: string | null
  /** The merchant's trade name, else its legal name. */
  merchantName: string | null
  merchantCategory: string | null
  /** The other side of a transfer: who received an outgoing one, who paid an incoming one. */
  counterpartyName: string | null
  /** {@link partyKeyOf}; set by the sync (it needs the secret), null until then. */
  partyKey: string | null
}

const BILL_MONTH = /^(\d{4})-(\d{2})$/

function billMonthOf(forecast: string | null | undefined): string | null {
  const match = forecast ? BILL_MONTH.exec(forecast) : null
  return match ? `${match[1]}-${match[2]}-01` : null
}

const personName = (value: string | null | undefined): string | null => {
  const name = value?.replace(/\s+/g, ' ').trim() ?? ''
  return name === '' ? null : name.slice(0, 120)
}

/** Outgoing → the receiver's name; incoming → the payer's (never the holder's own side). */
export function counterpartyOf(tx: PluggyTransaction): string | null {
  const side = tx.type === 'DEBIT' ? tx.paymentData?.receiver : tx.paymentData?.payer
  return personName(side?.name)
}

/** Full document digits (11 = CPF, 14 = CNPJ); null when absent, masked or malformed. */
function fullDocument(value: string | null | undefined): string | null {
  if (!value || /[*xX•]/.test(value)) return null
  const digits = value.replace(/\D/g, '')
  return digits.length === 11 || digits.length === 14 ? digits : null
}

/**
 * Who the other party of a transaction is, by document only: the other side
 * of a transfer as the institution reports it (`p`), else the merchant's CNPJ
 * of a purchase (`m`, Pluggy's enrichment). Null when there is no full
 * document: such a transaction is never "the same party" as another.
 */
export function partyDocumentOf(tx: PluggyTransaction): { kind: 'm' | 'p'; digits: string } | null {
  const side = tx.type === 'DEBIT' ? tx.paymentData?.receiver : tx.paymentData?.payer
  const transfer = fullDocument(side?.documentNumber?.value)
  if (transfer !== null) return { kind: 'p', digits: transfer }
  const cnpj = fullDocument(tx.merchant?.cnpj)
  return cnpj !== null && cnpj.length === 14 ? { kind: 'm', digits: cnpj } : null
}

/** `party_key`: the kind and an HMAC of the document, so the document is never stored. */
export async function partyKeyOf(tx: PluggyTransaction, secret: string): Promise<string | null> {
  const doc = partyDocumentOf(tx)
  return doc === null
    ? null
    : `${doc.kind}:${await holderKeyOf(`${doc.kind}:${doc.digits}`, secret)}`
}

/**
 * The day of a Pluggy `date` in São Paulo. A bare day comes as UTC midnight
 * and is kept; an instant (a Pix at 21h11 is `00:11Z` of the next day) is
 * read in America/Sao_Paulo, as the bank's statement shows it.
 */
export function transactionDay(date: string): string {
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.0+)?(Z|[+-]00:?00))?$/.test(date)) return date.slice(0, 10)
  const at = new Date(date)
  if (Number.isNaN(at.getTime())) return date.slice(0, 10)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}

/**
 * The direction comes from `type`, never from the sign of `amount`: Pluggy
 * normalizes card purchases to DEBIT while their `amount` stays positive.
 */
export function toFeedTransaction(tx: PluggyTransaction): FeedTransactionRow {
  const value = tx.amountInAccountCurrency ?? tx.amount
  const card = tx.creditCardMetadata
  return {
    externalId: tx.id,
    date: transactionDay(tx.date),
    amountCents: (tx.type === 'DEBIT' ? -1 : 1) * toCents(value),
    description: tx.description.trim(),
    status: tx.status ?? 'POSTED',
    category: tx.category ?? null,
    operationType: tx.operationType?.trim() || null,
    installmentNumber: card?.installmentNumber ?? null,
    totalInstallments: card?.totalInstallments ?? null,
    billMonth: billMonthOf(card?.billForecastDate),
    merchantName: tx.merchant?.name?.trim() || tx.merchant?.businessName?.trim() || null,
    merchantCategory: tx.merchant?.category?.trim() || null,
    counterpartyName: counterpartyOf(tx),
    partyKey: null,
  }
}

export type PluggyConfig = { clientId: string; clientSecret: string; itemIds: string[] }

/** Parses `KEY=value` lines (the `~/.config/fluxi/pluggy.env` format); env wins. */
export function parsePluggyConfig(
  file: string,
  env: Readonly<Record<string, string | undefined>>,
): PluggyConfig {
  const fromFile = new Map<string, string>()
  for (const line of file.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq > 0) fromFile.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim())
  }
  const read = (key: string) => env[key]?.trim() || fromFile.get(key) || ''
  const clientId = read('PLUGGY_CLIENT_ID')
  const clientSecret = read('PLUGGY_CLIENT_SECRET')
  const itemIds = read('PLUGGY_ITEM_IDS')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  const missing = [
    !clientId && 'PLUGGY_CLIENT_ID',
    !clientSecret && 'PLUGGY_CLIENT_SECRET',
    itemIds.length === 0 && 'PLUGGY_ITEM_IDS',
  ].filter(Boolean)
  if (missing.length > 0) {
    throw new Error(`missing ${missing.join(', ')} (env or ~/.config/fluxi/pluggy.env)`)
  }
  return { clientId, clientSecret, itemIds }
}
