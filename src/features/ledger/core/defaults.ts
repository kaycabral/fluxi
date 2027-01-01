import type { BudgetGroupColor, BudgetGroupGoal, BudgetGroupKey } from './types'

/**
 * Defaults every new space starts with. The database seeds them with
 * `public.seed_space_defaults` (latest version: migration `20270111120000_budget_group_colors`), called by the
 * `on_auth_user_created` trigger for the personal space and by the app for
 * every space the user creates; the Postgres suite asserts the seeded rows
 * equal these constants, so a change here needs a new migration that replaces
 * that function.
 */
export const DEFAULT_BUDGET_GROUPS: readonly {
  key: BudgetGroupKey
  name: string
  color: BudgetGroupColor
  goal: BudgetGroupGoal
  targetBps: number
}[] = [
  { key: 'essential', name: 'Essencial', color: 'violet', goal: 'limit', targetBps: 5000 },
  { key: 'comfort', name: 'Conforto', color: 'orange', goal: 'limit', targetBps: 1000 },
  { key: 'guilt_free', name: 'Livre', color: 'pink', goal: 'limit', targetBps: 1000 },
  { key: 'education', name: 'Educação', color: 'teal', goal: 'limit', targetBps: 500 },
  { key: 'investment', name: 'Investimento', color: 'brown', goal: 'minimum', targetBps: 2500 },
  // Planned spending (trips, a car); starts at 0% and the first goal in it proposes the share.
  { key: 'goals', name: 'Metas', color: 'yellow', goal: 'minimum', targetBps: 0 },
]

export type DefaultCategoryGroup = {
  group: string
  /** Emoji the user had in Notion (mirrors `public.default_category_emoji`); null when none. */
  emoji: string | null
  defaultBudgetGroup: BudgetGroupKey | null
  names: readonly string[]
}

/** The category group of income: only what is in it counts as income (`inflowReader`). */
export const INCOME_CATEGORY_GROUP = 'Renda'

export const DEFAULT_CATEGORY_GROUPS: readonly DefaultCategoryGroup[] = [
  {
    group: INCOME_CATEGORY_GROUP,
    emoji: '💵',
    defaultBudgetGroup: null,
    names: [
      'Salário',
      'Décimo terceiro',
      'Férias',
      'Bônus',
      'PPR',
      'Benefícios',
      'Dividendos',
      'Juros recebidos',
      'Outras receitas',
    ],
  },
  {
    group: 'Moradia',
    emoji: '🏠',
    defaultBudgetGroup: 'essential',
    names: [
      'Pagamento de aluguel',
      'Condomínio',
      'IPTU',
      'Manutenção e construção',
      'Outros gastos com moradia',
    ],
  },
  {
    group: 'Empréstimos',
    emoji: '🏦',
    defaultBudgetGroup: 'essential',
    names: ['Financiamento de imóvel', 'Financiamento de veículo', 'Outros empréstimos'],
  },
  {
    group: 'Mercado',
    emoji: '🛒',
    defaultBudgetGroup: 'essential',
    names: ['Supermercado e mercearia', 'Padaria', 'Feira livre', 'Outros gastos com mercado'],
  },
  {
    group: 'Contas',
    emoji: '📩',
    defaultBudgetGroup: 'essential',
    names: [
      'Energia elétrica',
      'Água e esgoto',
      'Internet',
      'Celular',
      'Gás',
      'Assinatura de serviços',
      'Outras contas',
    ],
  },
  {
    group: 'Saúde',
    emoji: '💊',
    defaultBudgetGroup: 'essential',
    names: ['Farmácia', 'Médico', 'Dentista', 'Psicólogo'],
  },
  {
    group: 'Seguros',
    emoji: '🛡',
    defaultBudgetGroup: 'essential',
    names: ['Plano de saúde', 'Seguro de automóvel', 'Seguro de vida'],
  },
  {
    group: 'Transporte',
    emoji: '🚐',
    defaultBudgetGroup: 'essential',
    names: [
      'Combustível',
      'Transporte por aplicativo',
      'Estacionamento',
      'Manutenção e reparo',
      'IPVA e licenciamento',
    ],
  },
  {
    group: 'Impostos',
    emoji: '📓',
    defaultBudgetGroup: 'essential',
    names: ['Imposto de renda', 'Outros impostos'],
  },
  {
    group: 'Comida e bebida',
    emoji: '🍽',
    defaultBudgetGroup: 'guilt_free',
    names: ['Restaurantes', 'Entrega', 'Cafeteria', 'Bares e álcool'],
  },
  {
    group: 'Entretenimento',
    emoji: '🎬',
    defaultBudgetGroup: 'guilt_free',
    names: ['Cinema', 'Ingressos e shows', 'Associações e clubes', 'Outros entretenimentos'],
  },
  {
    group: 'Viagem',
    emoji: '✈️',
    defaultBudgetGroup: 'guilt_free',
    names: ['Hospedagem', 'Passagem aérea e taxas', 'Outros gastos com viagem'],
  },
  {
    group: 'Compras',
    emoji: '🛍',
    defaultBudgetGroup: 'comfort',
    names: [
      'Vestuário e acessórios',
      'Eletrônicos',
      'Presentes',
      'Apps de música e vídeo',
      'Outras compras',
    ],
  },
  {
    group: 'Esportes',
    emoji: '⚽',
    defaultBudgetGroup: 'comfort',
    names: ['Academia', 'Outros esportes'],
  },
  {
    group: 'Cuidados pessoais',
    emoji: '💆',
    defaultBudgetGroup: 'comfort',
    names: ['Salão ou barbearia', 'Outros cuidados pessoais'],
  },
  {
    group: 'Educação',
    emoji: '📚',
    defaultBudgetGroup: 'education',
    names: ['Cursos de idiomas', 'Mensalidade escolar', 'Outros gastos com educação'],
  },
  {
    group: 'Investimentos',
    emoji: '💰',
    defaultBudgetGroup: 'investment',
    names: ['Renda fixa', 'Renda variável', 'Previdência privada', 'Tesouro direto'],
  },
  {
    // Bills paid by card or boleto: obligations until categorized better.
    group: 'Gastos diversos',
    emoji: '📅',
    defaultBudgetGroup: 'essential',
    names: ['Cartão de crédito', 'Boleto', 'Outros gastos'],
  },
  {
    // Money back when what it paid for has no better category: takes from the month's
    // spending without favoring a budget group.
    group: 'Gastos diversos',
    emoji: '📅',
    defaultBudgetGroup: null,
    names: ['Reembolso'],
  },
  {
    // Food and vet of a dependent, like the household's own.
    group: 'Animais de estimação',
    emoji: '🐾',
    defaultBudgetGroup: 'essential',
    names: ['Petshop', 'Veterinário'],
  },
]
