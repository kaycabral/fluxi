'use client'

import {
  type ActiveFilter,
  type KindFilter,
  NO_CATEGORY,
  ORIGIN_LABELS,
  type OriginFilter,
  type SearchQuery,
  type StatusFilter,
} from '@/features/ledger/core/search'
import { distinctTags, type LedgerData } from '@/features/ledger/core/view'
import { FilterMenu, type FilterMenuFilter, type FilterOption } from '@cbrl/design'

const KIND: readonly FilterOption[] = [
  { value: '', label: 'Todos' },
  { value: 'income', label: 'Entradas' },
  { value: 'expense', label: 'Saídas' },
  { value: 'transfer', label: 'Transferências' },
]
const STATUS: readonly FilterOption[] = [
  { value: '', label: 'Todos' },
  { value: 'paid', label: 'Pagos' },
  { value: 'unpaid', label: 'Não pagos' },
]
const ORIGIN: readonly FilterOption[] = [
  { value: '', label: 'Todas' },
  { value: 'bank', label: ORIGIN_LABELS.bank },
  { value: 'manual', label: ORIGIN_LABELS.manual },
]

const isKind = (v: string): v is KindFilter => KIND.some((o) => o.value === v)
const isStatus = (v: string): v is StatusFilter => STATUS.some((o) => o.value === v)
const isOrigin = (v: string): v is OriginFilter => ORIGIN.some((o) => o.value === v)

/** The filters each screen offers (a balance is of accounts only). */
const SCREEN_FILTERS = {
  calendar: ['kind', 'banks', 'accounts', 'category', 'budgetGroup', 'tag', 'status', 'origin'],
  dashboard: ['banks', 'accounts'],
} as const satisfies Record<string, readonly string[]>

/**
 * Filters of the calendar and of the dashboard on the DS `FilterMenu` (the Claude app's filter
 * menu): each filter as a drill-in showing its
 * value. The URL stays the source of truth: every change goes through
 * `onChange`.
 */
export function SearchFiltersMenu({
  data,
  query,
  chips,
  screen,
  onChange,
  onClear,
}: {
  data: LedgerData
  query: SearchQuery
  /** Filters in use (search text aside). */
  chips: readonly ActiveFilter[]
  /** Which screen's filters to offer. */
  screen: keyof typeof SCREEN_FILTERS
  onChange: (patch: Partial<SearchQuery>) => void
  onClear: () => void
}) {
  const groups = [...new Set(data.categories.map((c) => c.groupName))]
  const budgetGroups = [...data.budgetGroups]
    .filter((g) => !g.archived || g.key === query.budgetGroup)
    .sort((a, b) => a.sort - b.sort)
  const tags = distinctTags(data.entries)

  // Live accounts of the chosen banks (every bank when none), grouped by bank.
  const accountOptions = (banks: readonly string[]) =>
    data.banks
      .filter((bank) => banks.length === 0 || banks.includes(bank.id))
      .flatMap((bank) =>
        data.accounts
          .filter((a) => a.bankId === bank.id && !a.archived)
          .map((a) => ({ value: a.id, label: a.name, group: bank.name })),
      )

  const all: FilterMenuFilter[] = [
    {
      key: 'kind',
      label: 'Tipo',
      value: query.kind,
      options: KIND,
      onChange: (kind: string) => {
        if (isKind(kind)) onChange({ kind })
      },
    },
    {
      key: 'banks',
      kind: 'multi',
      label: 'Banco',
      allLabel: 'Todos os bancos',
      values: query.banks,
      // A bank with every account archived is gone, unless it is still chosen (to be unchosen).
      options: data.banks
        .filter((bank) => query.banks.includes(bank.id) || accountOptions([bank.id]).length > 0)
        .map((bank) => ({ value: bank.id, label: bank.name })),
      // Starts the accounts over: one chosen before would keep counting alone, whatever the banks.
      onChange: (banks: string[]) => onChange({ banks, accounts: [] }),
    },
    {
      key: 'accounts',
      kind: 'multi',
      label: 'Conta',
      allLabel: 'Todas as contas',
      values: query.accounts,
      options: accountOptions(query.banks),
      onChange: (accounts: string[]) => onChange({ accounts }),
    },
    {
      key: 'category',
      label: 'Categoria',
      value: query.category,
      options: [
        { value: '', label: 'Todas' },
        { value: NO_CATEGORY, label: 'Sem categoria' },
        ...groups.flatMap((group) => [
          { value: `g:${group}`, label: `${group} (todas)`, group },
          ...data.categories
            .filter((c) => c.groupName === group)
            .map((c) => ({ value: c.id, label: c.name, group })),
        ]),
      ],
      onChange: (category: string) => onChange({ category }),
    },
    {
      key: 'budgetGroup',
      label: 'Grupo',
      value: query.budgetGroup,
      options: [
        { value: '', label: 'Todos' },
        ...budgetGroups.map((g) => ({ value: g.key, label: g.name })),
      ],
      onChange: (budgetGroup: string) => onChange({ budgetGroup }),
    },
    ...(tags.length > 0
      ? [
          {
            key: 'tag',
            label: 'Tag',
            value: query.tag,
            options: [
              { value: '', label: 'Todas' },
              ...tags.map((t) => ({ value: t, label: `#${t}` })),
            ],
            onChange: (tag: string) => onChange({ tag }),
          },
        ]
      : []),
    {
      key: 'status',
      label: 'Status',
      value: query.status,
      options: STATUS,
      onChange: (status: string) => {
        if (isStatus(status)) onChange({ status })
      },
    },
    {
      key: 'origin',
      label: 'Origem',
      value: query.origin,
      options: ORIGIN,
      onChange: (origin: string) => {
        if (isOrigin(origin)) onChange({ origin })
      },
    },
  ]

  const keys: readonly string[] = SCREEN_FILTERS[screen]
  const filters = all.filter((f) => keys.includes(f.key))

  return <FilterMenu filters={filters} activeCount={chips.length} onClear={onClear} />
}
