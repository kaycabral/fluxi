'use client'

import { bankFilter } from '@/features/ledger/core/account-filter'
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

/**
 * Filters of `/transacoes` on the DS `FilterMenu` (the Claude app's filter
 * menu): "Selecionar" on top, then each filter as a drill-in showing its
 * value. The URL stays the source of truth: every change goes through
 * `onChange`.
 */
export function SearchFiltersMenu({
  data,
  query,
  chips,
  today,
  range,
  selecting,
  onToggleSelecting,
  onChange,
  onClear,
}: {
  data: LedgerData
  query: SearchQuery
  /** Filters in use (search text aside). */
  chips: readonly ActiveFilter[]
  today: string
  /** Bounds of the custom period's date pickers. */
  range: { min: string; max: string }
  selecting: boolean
  onToggleSelecting: () => void
  onChange: (patch: Partial<SearchQuery>) => void
  onClear: () => void
}) {
  const groups = [...new Set(data.categories.map((c) => c.groupName))]
  const budgetGroups = [...data.budgetGroups]
    .filter((g) => !g.archived || g.key === query.budgetGroup)
    .sort((a, b) => a.sort - b.sort)
  const tags = distinctTags(data.entries)
  const periodChip = chips.find((c) => c.key === 'period')?.label

  const filters: FilterMenuFilter[] = [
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
      presets: periodPresets(today),
      min: range.min,
      max: range.max,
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
      key: 'account',
      label: 'Banco ou conta',
      value: query.account,
      options: [
        { value: '', label: 'Todas as contas' },
        ...data.banks.flatMap((bank) => [
          { value: bankFilter(bank.id), label: `${bank.name} (todas)`, group: bank.name },
          ...data.accounts
            .filter((a) => a.bankId === bank.id && !a.archived)
            .map((a) => ({ value: a.id, label: a.name, group: bank.name })),
        ]),
      ],
      onChange: (account: string) => onChange({ account }),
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

  return (
    <FilterMenu
      filters={filters}
      activeCount={chips.length}
      onClear={onClear}
      // A custom range reads as its chip, as the rest of the screen shows it.
      labels={periodChip === undefined ? undefined : { range: () => periodChip }}
      leading={
        <DropdownMenuItem onSelect={onToggleSelecting}>
          {selecting ? <X /> : <ListChecks />}
          {selecting ? 'Concluir seleção' : 'Selecionar'}
        </DropdownMenuItem>
      }
    />
  )
}
