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
  AppBarActions,
  AppBarButton,
  Badge,
  Button,
  DateField,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuDrill,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FieldLabel,
} from '@cbrl/design'
import { ListChecks, ListFilter, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'

// Radix radio items speak strings; "all" options use this instead of ''.
const ALL = '__all__'
const toRadio = (value: string) => (value === '' ? ALL : value)
const fromRadio = (value: string) => (value === ALL ? '' : value)

type Option = readonly [value: string, label: string]

const KIND: readonly Option[] = [
  ['', 'Todos'],
  ['income', 'Entradas'],
  ['expense', 'Saídas'],
  ['transfer', 'Transferências'],
]
const STATUS: readonly Option[] = [
  ['', 'Todos'],
  ['paid', 'Pagos'],
  ['unpaid', 'Não pagos'],
]
const MONEY: readonly Option[] = [
  ['', 'Tudo'],
  ['available', 'Disponível'],
  ['benefit', 'Benefícios'],
]
const SORT: readonly Option[] = [
  ['asc', SORT_LABELS.asc],
  ['desc', SORT_LABELS.desc],
]

const isKind = (v: string): v is KindFilter => KIND.some(([k]) => k === v)
const isStatus = (v: string): v is StatusFilter => STATUS.some(([k]) => k === v)
const isMoney = (v: string): v is MoneyFilter => MONEY.some(([k]) => k === v)
const isSort = (v: string): v is SortOrder => v === 'asc' || v === 'desc'

const CUSTOM = '__custom__'

/** One filter as a drill-in: label over its current value, options inside. */
function Choice({
  label,
  value,
  current,
  onChange,
  children,
}: {
  label: string
  value: string
  current: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <DropdownMenuDrill label={label} value={current}>
      <DropdownMenuRadioGroup value={toRadio(value)} onValueChange={(v) => onChange(fromRadio(v))}>
        {children}
      </DropdownMenuRadioGroup>
    </DropdownMenuDrill>
  )
}

function Options({ options }: { options: readonly Option[] }) {
  return options.map(([value, label]) => (
    <DropdownMenuRadioItem key={value} value={toRadio(value)}>
      {label}
    </DropdownMenuRadioItem>
  ))
}

/**
 * Filters of `/painel/transacoes` as the Claude app's filter menu: "Selecionar"
 * on top, then each filter as a drill-in showing its value ("Categoria / Todas
 * ›"). Phones open it from a round button in the app bar; larger screens from
 * the "Filtros" button in the toolbar.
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
  /** Filters in use (search text aside): the values shown on each row. */
  chips: readonly ActiveFilter[]
  today: string
  /** Bounds of the custom period's date pickers. */
  range: { min: string; max: string }
  selecting: boolean
  onToggleSelecting: () => void
  onChange: (patch: Partial<SearchQuery>) => void
  onClear: () => void
}) {
  const [customOpen, setCustomOpen] = useState(false)
  const count = chips.length
  const label = (key: ActiveFilter['key'], fallback: string) =>
    chips.find((c) => c.key === key)?.label ?? fallback
  const presets = periodPresets(today)
  const preset = presets.find((p) => p.from === query.from && p.to === query.to)
  let period = ''
  if (preset) period = preset.key
  else if (query.from !== '' || query.to !== '') period = CUSTOM
  const groups = [...new Set(data.categories.map((c) => c.groupName))]
  const budgetGroups = [...data.budgetGroups]
    .filter((g) => !g.archived || g.key === query.budgetGroup)
    .sort((a, b) => a.sort - b.sort)
  const tags = distinctTags(data.entries)

  const content = (
    <DropdownMenuContent align="end" className="w-72">
      <DropdownMenuItem onSelect={onToggleSelecting}>
        {selecting ? <X /> : <ListChecks />}
        {selecting ? 'Concluir seleção' : 'Selecionar'}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <Choice
        label="Ordenar por"
        value={query.sort}
        current={SORT_LABELS[query.sort]}
        onChange={(sort) => {
          if (isSort(sort)) onChange({ sort })
        }}
      >
        <Options options={SORT} />
      </Choice>
      <Choice
        label="Período"
        value={period}
        current={preset?.label ?? label('period', 'Qualquer data')}
        onChange={(key) => {
          if (key === CUSTOM) return setCustomOpen(true)
          const next = presets.find((p) => p.key === key)
          onChange({ from: next?.from ?? '', to: next?.to ?? '' })
        }}
      >
        <Options
          options={[
            ['', 'Qualquer data'],
            ...presets.map((p) => [p.key, p.label] as const),
            [CUSTOM, 'Personalizado…'],
          ]}
        />
      </Choice>
      <Choice
        label="Tipo"
        value={query.kind}
        current={label('kind', 'Todos')}
        onChange={(kind) => {
          if (isKind(kind)) onChange({ kind })
        }}
      >
        <Options options={KIND} />
      </Choice>
      <Choice
        label="Banco ou conta"
        value={query.account}
        current={label('account', 'Todas as contas')}
        onChange={(account) => onChange({ account })}
      >
        <DropdownMenuRadioItem value={ALL}>Todas as contas</DropdownMenuRadioItem>
        {data.banks.map((bank) => (
          <div key={bank.id} role="group" aria-label={bank.name}>
            <DropdownMenuLabel>{bank.name}</DropdownMenuLabel>
            <DropdownMenuRadioItem value={bankFilter(bank.id)}>
              {bank.name} (todas)
            </DropdownMenuRadioItem>
            {data.accounts
              .filter((a) => a.bankId === bank.id && !a.archived)
              .map((account) => (
                <DropdownMenuRadioItem key={account.id} value={account.id}>
                  {account.name}
                </DropdownMenuRadioItem>
              ))}
          </div>
        ))}
      </Choice>
      <Choice
        label="Dinheiro"
        value={query.money}
        current={label('money', 'Tudo')}
        onChange={(money) => {
          if (isMoney(money)) onChange({ money })
        }}
      >
        <Options options={MONEY} />
      </Choice>
      <Choice
        label="Categoria"
        value={query.category}
        current={label('category', 'Todas')}
        onChange={(category) => onChange({ category })}
      >
        <DropdownMenuRadioItem value={ALL}>Todas</DropdownMenuRadioItem>
        {groups.map((group) => (
          <div key={group} role="group" aria-label={group}>
            <DropdownMenuLabel>{group}</DropdownMenuLabel>
            <DropdownMenuRadioItem value={`g:${group}`}>{group} (todas)</DropdownMenuRadioItem>
            {data.categories
              .filter((c) => c.groupName === group)
              .map((c) => (
                <DropdownMenuRadioItem key={c.id} value={c.id}>
                  {c.name}
                </DropdownMenuRadioItem>
              ))}
          </div>
        ))}
      </Choice>
      <Choice
        label="Grupo"
        value={query.budgetGroup}
        current={label('budgetGroup', 'Todos')}
        onChange={(budgetGroup) => onChange({ budgetGroup })}
      >
        <Options options={[['', 'Todos'], ...budgetGroups.map((g) => [g.key, g.name] as const)]} />
      </Choice>
      {tags.length > 0 && (
        <Choice
          label="Tag"
          value={query.tag}
          current={label('tag', 'Todas')}
          onChange={(tag) => onChange({ tag })}
        >
          <Options options={[['', 'Todas'], ...tags.map((t) => [t, `#${t}`] as const)]} />
        </Choice>
      )}
      <Choice
        label="Status"
        value={query.status}
        current={label('status', 'Todos')}
        onChange={(status) => {
          if (isStatus(status)) onChange({ status })
        }}
      >
        <Options options={STATUS} />
      </Choice>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={count === 0} onSelect={onClear}>
        Limpar filtros
      </DropdownMenuItem>
    </DropdownMenuContent>
  )

  return (
    <>
      {/* Phones: the round button on the right of the app bar. */}
      <AppBarActions>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <AppBarButton aria-label={count > 0 ? `Filtros (${count})` : 'Filtros'}>
              <ListFilter />
              {count > 0 && (
                <span
                  aria-hidden
                  className="bg-primary absolute top-1.5 right-1.5 size-2.5 rounded-full"
                />
              )}
            </AppBarButton>
          </DropdownMenuTrigger>
          {content}
        </DropdownMenu>
      </AppBarActions>
      {/* Larger screens: the toolbar button. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="max-md:hidden">
            <ListFilter /> Filtros
            {count > 0 && <Badge>{count}</Badge>}
          </Button>
        </DropdownMenuTrigger>
        {content}
      </DropdownMenu>
      {/* Mounted on open, so it starts from the period in use. */}
      {customOpen && (
        <CustomPeriodDialog
          onOpenChange={setCustomOpen}
          query={query}
          range={range}
          onApply={(from, to) => onChange({ from, to })}
        />
      )}
    </>
  )
}

/** "Personalizado…": any range, with the same date pickers as before. */
function CustomPeriodDialog({
  onOpenChange,
  query,
  range,
  onApply,
}: {
  onOpenChange: (open: boolean) => void
  query: SearchQuery
  range: { min: string; max: string }
  onApply: (from: string, to: string) => void
}) {
  const [from, setFrom] = useState(query.from)
  const [to, setTo] = useState(query.to)
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Período</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="q-from">De</FieldLabel>
            <DateField
              id="q-from"
              value={from}
              min={range.min}
              max={range.max}
              captionLayout="dropdown"
              placeholder="Início"
              onValueChange={setFrom}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="q-to">Até</FieldLabel>
            <DateField
              id="q-to"
              value={to}
              min={range.min}
              max={range.max}
              captionLayout="dropdown"
              placeholder="Fim"
              onValueChange={setTo}
            />
          </Field>
        </div>
        <DialogFooter>
          <Button
            onClick={() => {
              onApply(from, to)
              onOpenChange(false)
            }}
          >
            Aplicar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
