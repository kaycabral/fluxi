import { DEFAULT_BUDGET_GROUPS } from '@/features/ledger/core/defaults'
import { makeEntry } from '@/features/ledger/core/fixtures'
import type { LedgerBlock, LedgerHistory } from '@/features/ledger/core/history'
import type { Month } from '@/features/ledger/core/month'
import type { BudgetGroup, Entry } from '@/features/ledger/core/types'
import type { LedgerData, LedgerRefs } from '@/features/ledger/core/view'

/** The 6 default budget groups, as the database seeds them. */
export function sampleBudgetGroups(): BudgetGroup[] {
  return DEFAULT_BUDGET_GROUPS.map(({ key, name, color, goal }, sort) => ({
    key,
    name,
    color,
    goal,
    sort,
    archived: false,
  }))
}

/** Sample ledger for the UI tests (ids are UUIDs so the form schemas accept them). */
export const IDS = {
  btg: '00000000-0000-4000-8000-0000000000b1',
  nu: '00000000-0000-4000-8000-0000000000b2',
  cc: '00000000-0000-4000-8000-0000000000a1',
  card: '00000000-0000-4000-8000-0000000000a2',
  nucc: '00000000-0000-4000-8000-0000000000a3',
  old: '00000000-0000-4000-8000-0000000000a4',
  salaryCat: '00000000-0000-4000-8000-0000000000c1',
  powerCat: '00000000-0000-4000-8000-0000000000c2',
  gymCat: '00000000-0000-4000-8000-0000000000c3',
  salary: '00000000-0000-4000-8000-0000000000e1',
  salaryRest: '00000000-0000-4000-8000-0000000000e8',
  power: '00000000-0000-4000-8000-0000000000e2',
  once: '00000000-0000-4000-8000-0000000000e3',
  transfer: '00000000-0000-4000-8000-0000000000e4',
  buffet: '00000000-0000-4000-8000-0000000000e5',
  flash: '00000000-0000-4000-8000-0000000000b3',
  va: '00000000-0000-4000-8000-0000000000a5',
  voucher: '00000000-0000-4000-8000-0000000000e6',
  market: '00000000-0000-4000-8000-0000000000e7',
} as const

export function sampleData(overrides: Partial<LedgerData> = {}): LedgerData {
  return {
    banks: [
      { id: IDS.btg, name: 'BTG', sort: 0, archived: false },
      { id: IDS.nu, name: 'Nubank', sort: 1, archived: false },
    ],
    accounts: [
      {
        id: IDS.cc,
        bankId: IDS.btg,
        name: 'Conta',
        type: 'checking',
        // R$ 1.000,00 on Dec 1st: Sep–Nov move +R$ 1.220,00 before it.
        openingBalanceCents: -22000,
        archived: false,
      },
      {
        id: IDS.card,
        bankId: IDS.btg,
        name: 'Cartão',
        type: 'credit',
        openingBalanceCents: 0,
        archived: false,
      },
      {
        id: IDS.nucc,
        bankId: IDS.nu,
        name: 'Conta Nu',
        type: 'checking',
        openingBalanceCents: 20000,
        archived: false,
      },
      {
        id: IDS.old,
        bankId: IDS.nu,
        name: 'Antiga',
        type: 'investment',
        openingBalanceCents: 0,
        archived: true,
      },
    ],
    categories: [
      {
        id: IDS.salaryCat,
        groupName: 'Renda',
        name: 'Salário',
        defaultBudgetGroup: null,
        archived: false,
        emoji: '💵',
      },
      {
        id: IDS.powerCat,
        groupName: 'Contas',
        name: 'Energia elétrica',
        defaultBudgetGroup: 'essential',
        archived: false,
        emoji: '📩',
      },
      {
        id: IDS.gymCat,
        groupName: 'Esportes',
        name: 'Academia',
        defaultBudgetGroup: 'comfort',
        archived: false,
        emoji: null,
      },
    ],
    budgetGroups: sampleBudgetGroups(),
    entries: [
      makeEntry({
        id: IDS.salary,
        kind: 'income',
        description: 'Salário (Adiantamento)',
        amountCents: 200000,
        day: 20,
        accountId: IDS.cc,
        categoryId: IDS.salaryCat,
        budgetGroup: null,
        startMonth: '2026-11',
        tags: ['trabalho'],
      }),
      makeEntry({
        id: IDS.salaryRest,
        kind: 'income',
        description: 'Salário (Saldo)',
        amountCents: 300000,
        day: 5,
        accountId: IDS.cc,
        categoryId: IDS.salaryCat,
        budgetGroup: null,
        startMonth: '2026-12',
        tags: ['trabalho'],
      }),
      makeEntry({
        id: IDS.power,
        description: 'Luz',
        amountCents: -26000,
        day: 15,
        accountId: IDS.cc,
        categoryId: IDS.powerCat,
        budgetGroup: 'essential',
        startMonth: '2026-09',
        tags: ['casa'],
      }),
      makeEntry({
        id: IDS.once,
        description: 'Avulso',
        amountCents: -700000,
        day: 3,
        accountId: IDS.cc,
        budgetGroup: 'guilt_free',
        recurrence: 'none',
        startMonth: '2026-12',
      }),
      makeEntry({
        id: IDS.transfer,
        kind: 'transfer',
        description: 'Para o Nubank',
        amountCents: -40000,
        day: 6,
        accountId: IDS.cc,
        toAccountId: IDS.nucc,
        budgetGroup: null,
        startMonth: '2026-12',
      }),
      makeEntry({
        id: IDS.buffet,
        description: 'Buffet',
        amountCents: -250000,
        day: 25,
        accountId: IDS.cc,
        budgetGroup: 'comfort',
        recurrence: 'monthly',
        endMonth: '2027-11',
        startMonth: '2026-12',
      }),
    ],
    overrides: [],
    payments: [],
    feed: { connectedAccountIds: [], today: '2026-12-15' },
    ...overrides,
  }
}

/** {@link sampleData} plus a benefit account (VA at "Flash") with a monthly credit and spending. */
export function sampleDataWithBenefit(): LedgerData {
  const data = sampleData()
  return {
    ...data,
    banks: [...data.banks, { id: IDS.flash, name: 'Flash', sort: 2, archived: false }],
    accounts: [
      ...data.accounts,
      {
        id: IDS.va,
        bankId: IDS.flash,
        name: 'VA',
        type: 'benefit',
        openingBalanceCents: 30000,
        archived: false,
      },
    ],
    entries: [
      ...data.entries,
      makeEntry({
        id: IDS.voucher,
        kind: 'income',
        description: 'Crédito VA',
        amountCents: 80000,
        day: 1,
        accountId: IDS.va,
        budgetGroup: null,
        startMonth: '2026-12',
      }),
      makeEntry({
        id: IDS.market,
        description: 'Mercado VA',
        amountCents: -20000,
        day: 16,
        accountId: IDS.va,
        budgetGroup: 'essential',
        startMonth: '2026-12',
      }),
    ],
  }
}

export function sampleRefs(overrides: Partial<LedgerRefs> = {}): LedgerRefs {
  const data = sampleData()
  return {
    banks: data.banks,
    accounts: data.accounts,
    categories: data.categories,
    budgetGroups: data.budgetGroups,
    tags: ['casa', 'viagem'],
    today: '2026-12-15',
    connectedAccountIds: [],
    series: {},
    ...overrides,
  }
}

const isPlain = (data: LedgerData, { id, recurrence }: Entry) =>
  recurrence === 'none' && !data.overrides.some((o) => o.entryId === id)

/** `data` as `ledger_window` sends it from `since` on (no bank feed). */
export function windowOf(data: LedgerData, since: Month): LedgerData & { history: LedgerHistory } {
  const folded = data.entries.filter((e) => isPlain(data, e) && e.startMonth < since)
  const effect = (e: Entry, id: string) =>
    (e.accountId === id ? e.amountCents : 0) - (e.toAccountId === id ? e.amountCents : 0)
  const days = (id: string) =>
    folded
      .filter((e) => e.accountId === id || e.toAccountId === id)
      .map((e) => `${e.startMonth}-${String(e.day).padStart(2, '0')}`)
      .sort()
  return {
    ...data,
    entries: data.entries.filter((e) => !folded.includes(e)),
    payments: data.payments.filter((p) => !folded.some((e) => e.id === p.entryId)),
    history: {
      since,
      first: data.entries.map((e) => e.startMonth).sort()[0] ?? null,
      balances: data.accounts.map((a) => ({
        accountId: a.id,
        cents: folded.reduce((sum, e) => sum + effect(e, a.id), a.openingBalanceCents),
        firstDay: days(a.id)[0] ?? null,
      })),
    },
  }
}

/** The older block `[from, before)` of `data`, as `/api/ledger/older` sends it. */
export function blockOf(data: LedgerData, from: Month, before: Month): LedgerBlock {
  const entries = data.entries.filter(
    (e) => isPlain(data, e) && e.startMonth >= from && e.startMonth < before,
  )
  return {
    before,
    entries,
    payments: data.payments.filter((p) => entries.some((e) => e.id === p.entryId)),
    history: windowOf(data, from).history,
  }
}
