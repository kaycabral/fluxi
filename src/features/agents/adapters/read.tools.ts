import {
  accountName,
  percentOf,
  pick,
  pickAccount,
  pickCategory,
  presentLanding,
  reais,
  reaisOrNull,
} from '@/features/agents/core/present'
import { loadAssets } from '@/features/assets/adapters/assets.repo'
import {
  investedByGoal,
  isActive,
  limitUse,
  lowBalances,
  netWorth,
  yieldOf,
} from '@/features/assets/core/assets'
import { connectionHealth } from '@/features/bank-feed/core/health'
import { loadGoals } from '@/features/goals/adapters/goals.repo'
import { planningVersion, summarize } from '@/features/goals/core/goals'
import { listSpaceConnections } from '@/features/ledger/adapters/connections.repo'
import type { Scope } from '@/features/ledger/adapters/scope-filter'
import {
  loadBills,
  loadBudgetVersions,
  loadLedgerData,
  loadLedgerSince,
  loadRefs,
  loadSearch,
} from '@/features/ledger/adapters/views'
import { budgetGroupCell, budgetMonths, visibleBudgetGroups } from '@/features/ledger/core/budget'
import { accountBalancesOn, balanceSnapshot } from '@/features/ledger/core/dashboard'
import { addMonths } from '@/features/ledger/core/month'
import { groupPayables, landingDate, payablesWindow } from '@/features/ledger/core/payments'
import { isoDaySchema, monthSchema } from '@/features/ledger/core/schemas'
import {
  EMPTY_SEARCH_QUERY,
  ledgerSpan,
  NO_CATEGORY,
  orderedRange,
  searchKey,
  searchOccurrences,
  type SearchQuery,
} from '@/features/ledger/core/search'
import { subscriptionsOf } from '@/features/ledger/core/subscriptions'
import { ledgerOf, projectWindow, type LedgerRefs } from '@/features/ledger/core/view'
import { z } from 'zod'
import { callerIn, read, spaceInput, timeZoneInput, tool } from './tool'

/** What an agent may see: the same loads and sums as the screens, over its person's data. */

/** A series has no end: how far a list may look ahead. */
const MAX_MONTHS_AHEAD = 60

const overview = tool({
  name: 'get_overview',
  title: 'Resumo',
  description:
    'Saldo de hoje por conta, previsão para o fim do mês, entradas e saídas do mês e contas que vão ficar negativas. Comece por aqui. No mês, "net" = "income" (renda) + "money_in_without_category" + "other_money_in" (o que entrou e não é renda: resgate, empréstimo) - "expenses". Em "will_go_negative", "missing" é o que falta em "on", o primeiro dia negativo; "worst_missing", o que falta em "worst_on", o pior dia até o fim do próximo mês.',
  access: 'read',
  input: z.strictObject({ space: spaceInput }),
  async run(context, input) {
    const { scope, today, space, otherSpaces } = await callerIn(context, input.space)
    const month = today.slice(0, 7)
    const data = read(await loadLedgerSince(scope, month, today))
    const results = projectWindow(data, month, addMonths(month, 1))
    const [current] = results
    const snapshot = balanceSnapshot(results, today)
    const balances =
      current === undefined ? {} : accountBalancesOn(current, Number(today.slice(8, 10)))
    const nameOf = (id: string) => {
      const account = data.accounts.find((a) => a.id === id)
      return account === undefined ? null : accountName(account, data)
    }
    return {
      space,
      other_spaces: otherSpaces,
      today,
      balance_today: reaisOrNull(snapshot?.todayCents ?? null),
      balance_at_month_end: reaisOrNull(snapshot?.monthEndCents ?? null),
      month: current && {
        income: reais(current.totals.incomeCents),
        money_in_without_category: reais(current.totals.unclassifiedCents),
        other_money_in: reais(
          current.totals.inflowCents -
            current.totals.incomeCents -
            current.totals.unclassifiedCents,
        ),
        expenses: reais(current.totals.expenseCents),
        net: reais(current.totals.netCents),
      },
      accounts: data.accounts
        .filter((a) => !a.archived)
        .map((a) => ({
          id: a.id,
          name: accountName(a, data),
          type: a.type,
          balance: reaisOrNull(balances[a.id] ?? null),
          connected_to_bank: data.feed.connectedAccountIds.includes(a.id),
        })),
      will_go_negative: lowBalances(results, data.accounts, today).map((low) => ({
        account: nameOf(low.accountId),
        on: low.date,
        missing: reais(low.firstMissingCents),
        worst_on: low.worstDate,
        worst_missing: reais(low.missingCents),
      })),
    }
  },
})

const searchInput = z.strictObject({
  space: spaceInput,
  text: z
    .string()
    .max(200)
    .default('')
    .describe('Palavras da descrição, estabelecimento, pessoa, categoria ou tag; ou um valor.'),
  from: isoDaySchema.optional().describe('Primeiro dia, YYYY-MM-DD.'),
  to: isoDaySchema.optional().describe('Último dia, YYYY-MM-DD.'),
  type: z.enum(['income', 'expense', 'transfer']).optional(),
  account: z.string().optional().describe('Nome ou id da conta.'),
  category: z
    .string()
    .optional()
    .describe('Nome ou id da categoria, ou de uma categoria principal; "none" = sem categoria.'),
  budget_group: z.string().optional().describe('Nome do grupo do orçamento.'),
  tag: z.string().optional(),
  status: z.enum(['paid', 'unpaid']).optional(),
  origin: z.enum(['bank', 'manual']).optional(),
  limit: z.number().int().min(1).max(200).default(50),
})

function categoryFilter(wanted: string | undefined, { categories }: LedgerRefs): string {
  if (wanted === undefined) return ''
  if (wanted === NO_CATEGORY) return NO_CATEGORY
  const group = categories.find((c) => searchKey(c.groupName) === searchKey(wanted))
  if (group !== undefined) return `g:${group.groupName}`
  return pickCategory(categories, wanted).id
}

/** Nothing asked = this month; something asked = whenever it was. */
function rangeOf(
  { text, from, to, category }: z.output<typeof searchInput>,
  today: string,
): Pick<SearchQuery, 'from' | 'to'> {
  const asked = text.trim() !== '' || category !== undefined || from !== undefined
  if (asked || to !== undefined) return { from: from ?? '', to: to ?? '' }
  return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-31` }
}

function queryOf(input: z.output<typeof searchInput>, refs: LedgerRefs): SearchQuery {
  const account =
    input.account === undefined ? null : pickAccount(refs.accounts, input.account, refs)
  const group =
    input.budget_group === undefined
      ? null
      : pick(
          refs.budgetGroups.map((g) => ({ id: g.key, name: g.name })),
          input.budget_group,
          { what: 'Grupo', nameOf: (g) => g.name },
        )
  return orderedRange({
    ...EMPTY_SEARCH_QUERY,
    ...rangeOf(input, refs.today),
    text: input.text,
    kind: input.type ?? '',
    accounts: account === null ? [] : [account.id],
    category: categoryFilter(input.category, refs),
    budgetGroup: group?.id ?? '',
    tag: input.tag ?? '',
    status: input.status ?? '',
    origin: input.origin ?? '',
  })
}

/** Every occurrence `query` finds in the whole ledger, as the search of the app does. */
async function findOccurrences(scope: Scope, refs: LedgerRefs, query: SearchQuery) {
  const { today } = refs
  const found = read(await loadSearch(scope, query, today))
  const data = ledgerOf(found, refs, today)
  const span = ledgerSpan(data.entries, today.slice(0, 7))
  const furthest = addMonths(today.slice(0, 7), MAX_MONTHS_AHEAD)
  const last = query.to === '' ? span.to : query.to.slice(0, 7)
  const months = projectWindow(data, span.from, last < furthest ? last : furthest)
  const asked = { ...query, text: found.text ?? query.text }
  return {
    data,
    searchedInstead: found.text ?? null,
    occurrences: searchOccurrences(months, asked, data),
  }
}

const transactions = tool({
  name: 'list_transactions',
  title: 'Transações',
  description:
    'Busca e lista transações, realizadas e previstas, da mais nova para a mais antiga, com os totais de tudo o que foi achado. Sem filtro nenhum, as do mês atual.',
  access: 'read',
  input: searchInput,
  async run(context, input) {
    const { scope, today, space } = await callerIn(context, input.space)
    const refs = read(await loadRefs(scope, today))
    const query = queryOf(input, refs)
    const { data, occurrences, searchedInstead } = await findOccurrences(scope, refs, query)
    const sum = (keep: (cents: number) => boolean) =>
      reais(
        occurrences
          .map(({ landing }) => (landing.entry.kind === 'transfer' ? 0 : landing.amountCents))
          .filter(keep)
          .reduce((total, cents) => total + cents, 0),
      )
    return {
      space,
      from: query.from || null,
      to: query.to || null,
      ...(searchedInstead === null ? {} : { nothing_matched_so_searched: searchedInstead }),
      found: occurrences.length,
      money_in: sum((cents) => cents > 0),
      money_out: sum((cents) => cents < 0),
      transactions: occurrences
        .slice(0, input.limit)
        .map(({ landing }) => presentLanding(landing, data, refs.series)),
    }
  },
})

const bills = tool({
  name: 'list_bills',
  title: 'Contas a pagar e a receber',
  description:
    'O que ainda não foi pago ou recebido: atrasadas, próximos 7 dias, resto do mês e próximo mês, com totais.',
  access: 'read',
  input: z.strictObject({ space: spaceInput }),
  async run(context, input) {
    const { scope, today, space } = await callerIn(context, input.space)
    const refs = read(await loadRefs(scope, today))
    const [data, open] = await Promise.all([
      loadLedgerSince(scope, today.slice(0, 7), today).then(read),
      loadBills(scope, today).then(read),
    ])
    const { connectedAccountIds, forecasts } = data.feed
    const own = ledgerOf(
      { ...open, connectedAccountIds: [...connectedAccountIds], forecasts },
      refs,
      today,
    )
    const window = payablesWindow(today.slice(0, 7))
    const landings = projectWindow(own, window.from, window.to).flatMap((m) => m.landings)
    return {
      space,
      today,
      groups: groupPayables(landings, own.payments, today).map((group) => ({
        name: group.label,
        to_receive: reais(group.incomeCents),
        to_pay: reais(group.expenseCents),
        transfers: reais(group.transferCents),
        transactions: group.items.map(({ landing }) => presentLanding(landing, own, refs.series)),
      })),
    }
  },
})

const LIGHTS = { good: 'dentro da meta', warn: 'perto do limite', bad: 'fora da meta' } as const

const budget = tool({
  name: 'get_budget',
  title: 'Orçamento',
  description:
    'Quanto cada grupo do orçamento usou da renda num mês, contra a meta. "limit" = gastar até a meta; "minimum" = guardar ao menos a meta.',
  access: 'read',
  input: z.strictObject({
    space: spaceInput,
    month: monthSchema.optional().describe('YYYY-MM. Sem ele, o mês atual.'),
  }),
  async run(context, input) {
    const { scope, today, space } = await callerIn(context, input.space)
    const month = input.month ?? today.slice(0, 7)
    const [data, versions] = await Promise.all([
      loadLedgerSince(scope, month, today).then(read),
      loadBudgetVersions(scope).then(read),
    ])
    const months = budgetMonths(projectWindow(data, month, month), versions)
    const [current] = months
    if (current === undefined) return { space, month, groups: [] }
    return {
      space,
      month,
      income: reais(current.incomeCents),
      money_in_without_category: reais(current.unclassifiedCents),
      groups: visibleBudgetGroups(data.budgetGroups, months).map((group) => {
        const cell = budgetGroupCell(group, current)
        return {
          key: group.key,
          name: group.name,
          goal: group.goal,
          spent: reais(cell.plannedCents),
          percent_of_income: percentOf(cell.ratio),
          target: reaisOrNull(cell.targetCents),
          target_percent: cell.targetBps === null ? null : cell.targetBps / 100,
          status: cell.light === null ? null : LIGHTS[cell.light],
        }
      }),
    }
  },
})

const goals = tool({
  name: 'list_goals',
  title: 'Objetivos',
  description:
    'Os objetivos financeiros: quanto já tem, quanto falta, quanto entra por mês e quando chega lá.',
  access: 'read',
  input: z.strictObject({ space: spaceInput }),
  async run(context, input) {
    const { scope, today, space } = await callerIn(context, input.space)
    const month = today.slice(0, 7)
    const [data, versions, own, assets] = await Promise.all([
      loadLedgerData(scope, { from: month, to: month }, today).then(read),
      loadBudgetVersions(scope).then(read),
      loadGoals(scope).then(read),
      loadAssets(scope).then(read),
    ])
    const results = projectWindow(data, addMonths(month, -24), month)
    const { pots } = summarize(
      {
        goals: own,
        months: budgetMonths(results, versions),
        current: month,
        accountBalances: results.at(-1)?.closingBalances ?? {},
        investedByGoal: investedByGoal(assets.investments),
        version: planningVersion(versions),
      },
      data.budgetGroups,
    )
    return {
      space,
      groups: pots.map((pot) => ({
        name: data.budgetGroups.find((g) => g.key === pot.group)?.name ?? pot.group,
        monthly: reais(pot.potCents),
        free: reais(pot.freeCents),
        goals: pot.plans.map((plan) => ({
          id: plan.goal.id,
          name: plan.goal.name,
          kind: plan.goal.kind,
          saved: reais(plan.savedCents),
          target: reais(plan.targetCents),
          monthly: reais(plan.monthlyCents),
          monthly_needed: reaisOrNull(plan.neededCents),
          due: plan.due,
          months_to_target: plan.etaMonths,
          status: plan.status,
        })),
      })),
    }
  },
})

const assetsTool = tool({
  name: 'get_net_worth',
  title: 'Patrimônio',
  description: 'O que se tem e o que se deve: contas, investimentos, empréstimos e cartões.',
  access: 'read',
  input: z.strictObject({ space: spaceInput }),
  async run(context, input) {
    const { scope, today, space } = await callerIn(context, input.space)
    const month = today.slice(0, 7)
    const [data, assets] = await Promise.all([
      loadLedgerSince(scope, month, today).then(read),
      loadAssets(scope).then(read),
    ])
    const [current] = projectWindow(data, month, month)
    const balances =
      current === undefined ? {} : accountBalancesOn(current, Number(today.slice(8, 10)))
    const totals = netWorth(balances, data.accounts, assets)
    return {
      space,
      today,
      total: reais(totals.totalCents),
      in_accounts: reais(totals.accountsCents),
      invested: reais(totals.investedCents),
      owed: reais(totals.debtCents),
      investments: assets.investments.filter(isActive).map((i) => {
        const gain = yieldOf(i)
        return {
          name: i.name,
          institution: i.institution,
          balance: reais(i.balanceCents),
          invested: reais(i.investedCents),
          profit: reais(i.profitCents),
          yield_percent: gain === null ? null : percentOf(gain.total),
          due_on: i.dueOn,
          redeemable_from: i.liquidOn,
        }
      }),
      loans: assets.loans
        .filter((loan) => !loan.settled)
        .map((loan) => ({
          name: loan.name,
          institution: loan.institution,
          owed: reais(loan.remainingCents),
          installment: reaisOrNull(loan.installmentCents),
          installments_paid: loan.installmentsPaid,
          installments_total: loan.installmentsTotal,
          ends_on: loan.endsOn,
        })),
      cards: assets.cards.flatMap((card) => {
        const account = data.accounts.find((a) => a.id === card.accountId && !a.archived)
        if (account === undefined) return []
        const use = limitUse(card)
        return [
          {
            name: accountName(account, data),
            limit: reais(card.limitCents),
            available: reais(card.availableCents),
            used_percent: use === null ? null : percentOf(use),
          },
        ]
      }),
    }
  },
})

const subscriptions = tool({
  name: 'list_subscriptions',
  title: 'Assinaturas',
  description: 'Os serviços que dá para cancelar: valor, próxima cobrança e as que já acabaram.',
  access: 'read',
  input: z.strictObject({ space: spaceInput }),
  async run(context, input) {
    const { scope, today, space } = await callerIn(context, input.space)
    const data = read(await loadLedgerSince(scope, today.slice(0, 7), today))
    const { items, monthlyCents } = subscriptionsOf(data, today)
    return {
      space,
      monthly_total: reais(-Math.abs(monthlyCents)),
      subscriptions: items.map(({ entry, next, until }) => ({
        id: entry.id,
        description: entry.description,
        amount: reais(next?.amountCents ?? entry.amountCents),
        every: entry.recurrence === 'yearly' ? 'year' : 'month',
        next_charge: next === null ? null : landingDate(next),
        ended_in: until,
      })),
    }
  },
})

const references = tool({
  name: 'list_references',
  title: 'Contas, categorias, grupos e tags',
  description:
    'Os nomes que as outras ferramentas aceitam: contas, categorias, grupos do orçamento, tags e espaços.',
  access: 'read',
  input: z.strictObject({ space: spaceInput }),
  async run(context, input) {
    const { scope, today, space, otherSpaces } = await callerIn(context, input.space)
    const refs = read(await loadRefs(scope, today))
    return {
      space,
      other_spaces: otherSpaces,
      accounts: refs.accounts
        .filter((a) => !a.archived)
        .map((a) => ({
          id: a.id,
          name: accountName(a, refs),
          type: a.type,
          connected_to_bank: refs.connectedAccountIds.includes(a.id),
        })),
      categories: refs.categories
        .filter((c) => !c.archived)
        .map((c) => ({ id: c.id, name: c.name, group: c.groupName })),
      budget_groups: refs.budgetGroups
        .filter((g) => !g.archived)
        .map((g) => ({ key: g.key, name: g.name, goal: g.goal })),
      tags: refs.tags,
    }
  },
})

const connections = tool({
  name: 'check_connections',
  title: 'Conexões com os bancos',
  description: 'Se cada banco conectado está atualizado e, quando não está, por quê.',
  access: 'read',
  input: z.strictObject({ space: spaceInput, time_zone: timeZoneInput }),
  async run(context, input) {
    const { scope, space } = await callerIn(context, input.space)
    const clock = { now: context.now, timeZone: input.time_zone }
    return {
      space,
      time_zone: input.time_zone,
      connections: (await listSpaceConnections(scope)).map(({ institution, status }) => {
        const health = connectionHealth(status, clock)
        return {
          bank: institution,
          status: health.level,
          reason: health.reason,
          bank_updated_at: health.updatedAt,
          fluxi_checked_at: health.checkedAt,
        }
      }),
    }
  },
})

export const READ_TOOLS = [
  overview,
  transactions,
  bills,
  budget,
  goals,
  assetsTool,
  subscriptions,
  references,
  connections,
]
