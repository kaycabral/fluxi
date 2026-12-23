'use client'

import {
  type ActiveFilter,
  type KindFilter,
  type MoneyFilter,
  periodPresets,
  type SearchQuery,
  SORT_LABELS,
  type SortOrder,
  type StatusFilter,
} from '@/features/ledger/core/search'
import { distinctTags, type LedgerData } from '@/features/ledger/core/view'
import {
  DropdownMenuItem,
  FilterMenu,
  type FilterMenuFilter,
  type FilterOption,
} from '@cbrl/design'
import { ListChecks, X } from 'lucide-react'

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
const MONEY: readonly FilterOption[] = [
  { value: '', label: 'Tudo' },
  { value: 'available', label: 'Disponível' },
  { value: 'benefit', label: 'Benefícios' },
]
const SORT: readonly FilterOption[] = [
  { value: 'asc', label: SORT_LABELS.asc },
  { value: 'desc', label: SORT_LABELS.desc },
]

const isKind = (v: string): v is KindFilter => KIND.some((o) => o.value === v)
const isStatus = (v: string): v is StatusFilter => STATUS.some((o) => o.value === v)
const isMoney = (v: string): v is MoneyFilter => MONEY.some((o) => o.value === v)
const isSort = (v: string): v is SortOrder => v === 'asc' || v === 'desc'

/** The filters each screen offers (the calendar picks the dates; a balance is of accounts only). */
const SCREEN_FILTERS = {
  transactions: null,
  calendar: ['kind', 'banks', 'accounts', 'money', 'category', 'budgetGroup', 'tag', 'status'],
  dashboard: ['banks', 'accounts', 'money'],
} as const satisfies Record<string, readonly string[] | null>

/**
 * Filters of `/transacoes`, the calendar and the dashboard on the DS `FilterMenu` (the Claude app's filter
 * menu): "Selecionar" on top, then each filter as a drill-in showing its
 * value. The URL stays the source of truth: every change goes through
 * `onChange`.
 */
export function SearchFiltersMenu({
  data,
  query,
  chips,
  screen = 'transactions',
  today = '',
  range,
  selecting = false,
  onToggleSelecting,
  onChange,
  onClear,
}: {
  data: LedgerData
  query: SearchQuery
  /** Filters in use (search text aside). */
  chips: readonly ActiveFilter[]
  /** Which screen's filters to offer. */
  screen?: keyof typeof SCREEN_FILTERS
  today?: string
  /** Bounds of the custom period's date pickers. */
  range?: { min: string; max: string }
  selecting?: boolean
  onToggleSelecting?: () => void
  onChange: (patch: Partial<SearchQuery>) => void
  onClear: () => void
}) {
  const groups = [...new Set(data.categories.map((c) => c.groupName))]
  const budgetGroups = [...data.budgetGroups]
    .filter((g) => !g.archived || g.key === query.budgetGroup)
    .sort((a, b) => a.sort - b.sort)
  const tags = distinctTags(data.entries)
  const periodChip = chips.find((c) => c.key === 'period')?.label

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
      key: 'sort',
      label: 'Ordenar por',
      value: query.sort,
      options: SORT,
      onChange: (sort: string) => {
        if (isSort(sort)) onChange({ sort })
      },
    },
    {
      key: 'period',
      kind: 'period',
      label: 'Período',
      from: query.from,
      to: query.to,
      presets: screen === 'transactions' ? periodPresets(today) : [],
      min: range?.min,
      max: range?.max,
      onChange: (from, to) => onChange({ from, to }),
    },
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
      options: data.banks.map((bank) => ({ value: bank.id, label: bank.name })),
      // A bank left out takes its accounts out of the account filter too.
      onChange: (banks: string[]) =>
        onChange({
          banks,
          accounts: query.accounts.filter((id) =>
            accountOptions(banks).some((o) => o.value === id),
          ),
        }),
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
      key: 'money',
      label: 'Dinheiro',
      value: query.money,
      options: MONEY,
      onChange: (money: string) => {
        if (isMoney(money)) onChange({ money })
      },
    },
    {
      key: 'category',
      label: 'Categoria',
      value: query.category,
      options: [
        { value: '', label: 'Todas' },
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
  ]

  const keys: readonly string[] | null = SCREEN_FILTERS[screen]
  const filters = keys === null ? all : all.filter((f) => keys.includes(f.key))

  return (
    <FilterMenu
      filters={filters}
      activeCount={chips.length}
      onClear={onClear}
      // A custom range reads as its chip, as the rest of the screen shows it.
      labels={periodChip === undefined ? undefined : { range: () => periodChip }}
      leading={
        onToggleSelecting === undefined ? undefined : (
          <DropdownMenuItem onSelect={onToggleSelecting}>
            {selecting ? <X /> : <ListChecks />}
            {selecting ? 'Concluir seleção' : 'Selecionar'}
          </DropdownMenuItem>
        )
      }
    />
  )
}
