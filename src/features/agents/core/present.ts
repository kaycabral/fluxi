import { partyName } from '@/features/ledger/core/counterparty'
import type { Landing } from '@/features/ledger/core/occurrence'
import { landingDate, paymentStatus } from '@/features/ledger/core/payments'
import { searchKey } from '@/features/ledger/core/search'
import { repetitionOf, type SeriesRefs } from '@/features/ledger/core/series'
import type { LedgerData } from '@/features/ledger/core/view'

/** What an agent reads and says, to and from the domain. Money in reais, never cents. */

export const reais = (cents: number): number => cents / 100
export const reaisOrNull = (cents: number | null): number | null =>
  cents === null ? null : reais(cents)
export const centsOf = (amount: number): number => Math.round(amount * 100)
export const percentOf = (ratio: number): number => Math.round(ratio * 1000) / 10

/** A request that cannot be met as made: the message says what to do about it. */
export class RequestError extends Error {}

/** What is told of the choices when a name is refused. */
const MAX_CHOICES = 40

/** The words of a name, without accents, case or what only separates them ("Banco · Conta"). */
const wordsOf = (text: string): string[] => searchKey(text).match(/[\p{L}\p{N}]+/gu) ?? []

/** What `wanted` names, the closest way there is: as is, part of a name, or words of it in any order. */
function named<T>(items: readonly T[], wanted: string, nameOf: (item: T) => string): T[] {
  const key = searchKey(wanted).trim()
  const words = wordsOf(wanted)
  if (words.length === 0) return []
  const ways: ((name: string) => boolean)[] = [
    (name) => searchKey(name) === key,
    (name) => searchKey(name).includes(key),
    (name) => {
      const own = wordsOf(name)
      return words.every((word) => own.some((w) => w.startsWith(word)))
    },
  ]
  for (const says of ways) {
    const found = items.filter((item) => says(nameOf(item)))
    if (found.length > 0) return found
  }
  return []
}

/**
 * The one item `wanted` (an id or a name, as people write it) says; several or
 * none is refused with the choices, so an agent never guesses. `shortOf`: a
 * shorter name it also goes by.
 */
export function pick<T extends { id: string }>(
  items: readonly T[],
  wanted: string,
  {
    what,
    nameOf,
    shortOf,
  }: { what: string; nameOf: (item: T) => string; shortOf?: (item: T) => string },
): T {
  const byId = items.find((item) => item.id === wanted)
  if (byId !== undefined) return byId
  const short = shortOf === undefined ? [] : named(items, wanted, shortOf)
  const full = named(items, wanted, nameOf)
  const found = short.length > 0 ? short : full
  const [only] = found
  if (only !== undefined && found.length === 1) return only
  const options = found.length > 0 ? found : items
  const choices = options.slice(0, MAX_CHOICES).map((item) => `${nameOf(item)} (${item.id})`)
  const left = options.length - choices.length
  if (left > 0) choices.push(`e mais ${left}, em list_references`)
  throw new RequestError(
    `${what}: ${found.length > 1 ? 'mais de um corresponde a' : 'nada corresponde a'} "${wanted}". Opções: ${choices.join('; ') || 'nenhuma'}`,
  )
}

type Names = Pick<LedgerData, 'accounts' | 'banks' | 'categories' | 'budgetGroups'>

/** "Banco · Conta": two banks may have accounts of the same name. */
export function accountName(
  account: Pick<LedgerData['accounts'][number], 'name' | 'bankId'>,
  { banks }: Pick<Names, 'banks'>,
): string {
  const bank = banks.find((b) => b.id === account.bankId)
  return bank === undefined ? account.name : `${bank.name} · ${account.name}`
}

/** The account `wanted` says, by the name {@link accountName} gives it. */
export const pickAccount = (
  accounts: LedgerData['accounts'],
  wanted: string,
  names: Pick<Names, 'banks'>,
) => pick(accounts, wanted, { what: 'Conta', nameOf: (a) => accountName(a, names) })

/** "Grupo · Categoria", as every answer says it. */
export const categoryName = ({
  groupName,
  name,
}: Pick<LedgerData['categories'][number], 'groupName' | 'name'>): string => `${groupName} · ${name}`

/** The category `wanted` says: "Grupo · Categoria" or only its own name. */
export const pickCategory = (categories: LedgerData['categories'], wanted: string) =>
  pick(categories, wanted, { what: 'Categoria', nameOf: categoryName, shortOf: (c) => c.name })

/** One occurrence of a transaction, with names for what the domain keeps as ids. */
export function presentLanding(landing: Landing, data: LedgerData, series: SeriesRefs) {
  const { entry } = landing
  const nameOfAccount = (id: string | null) => {
    const account = data.accounts.find((a) => a.id === id)
    return account === undefined ? null : accountName(account, data)
  }
  const category = data.categories.find((c) => c.id === entry.categoryId)
  const group = data.budgetGroups.find((g) => g.key === entry.budgetGroup)
  const repetition = repetitionOf(entry, series)
  return {
    id: entry.id,
    /** With the id, which occurrence of it this is. */
    occurrence: landing.competence,
    date: landingDate(landing),
    description: entry.description,
    party: partyName(entry),
    type: entry.kind,
    amount: reais(landing.amountCents),
    account: nameOfAccount(entry.accountId),
    to_account: nameOfAccount(entry.toAccountId),
    category: category === undefined ? null : categoryName(category),
    budget_group: group?.name ?? null,
    tags: entry.tags,
    status: paymentStatus(landing, data.payments, data.feed.today),
    origin: entry.fromBank ? 'bank' : 'manual',
    /** In the words create_transaction takes. */
    repeats: repetition === null || repetition.recurrence === 'none' ? 'no' : repetition.recurrence,
    /** 2 = every other month (or year). */
    repeats_every: repetition?.repeatEvery ?? null,
    subscription: repetition?.subscription ?? false,
  }
}
