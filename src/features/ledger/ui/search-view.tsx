'use client'

import { accountLabel } from '@/features/ledger/core/account-filter'
import { shortDate } from '@/features/ledger/core/format'
import { budgetGroupDot, paidLabel, RECURRENCE_LABELS } from '@/features/ledger/core/labels'
import { paymentFor } from '@/features/ledger/core/payments'
import {
  activeFilters,
  EMPTY_SEARCH_QUERY,
  landingBounds,
  ledgerSpan,
  orderedRange,
  parseSearchParams,
  pickerRange,
  searchAccountIds,
  searchOccurrences,
  searchTotals,
  searchWindow,
  type ActiveFilter,
  type Occurrence,
  type SearchQuery,
  type SearchTotals,
} from '@/features/ledger/core/search'
import {
  installmentLabel,
  projectWindow,
  targetFor,
  type LedgerData,
} from '@/features/ledger/core/view'
import {
  Badge,
  Button,
  Checkbox,
  cn,
  List,
  ListItemMedia,
  PageHeader,
  SearchInput,
  type EmptyStateProps,
} from '@cbrl/design'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ListChecks, Plus, X } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { useDeferredValue, useMemo, useState } from 'react'
import { BankMark } from './bank-mark'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'
import { SearchFiltersMenu } from './search-filters-menu'
import { SelectionBar, useEntrySelection } from './selection-bar'
import { transactionsHref } from './transactions-link'

const PAGE_SIZE = 50

const KIND_ICONS = {
  income: ArrowDownLeft,
  expense: ArrowUpRight,
  transfer: ArrowLeftRight,
} as const

type Props = {
  /** The whole ledger (the list filters it on the client). */
  data: LedgerData
  /** `YYYY-MM-DD`. */
  today: string
}

/**
 * "Transações": every occurrence of the ledger as a flat list, oldest first,
 * with a live search box and the other filters behind a "Filtros" button.
 * Runs on the client over the loaded ledger; the query lives in the URL
 * (`SEARCH_PARAMS`), replaced in place: no history entry, no server request.
 */
export function SearchView({ data, today }: Props) {
  const { openEdit, openNew } = useLedgerUi()
  const queryKey = useSearchParams().toString()
  const query = useMemo(() => parseSearchParams(new URLSearchParams(queryKey)), [queryKey])
  // The page number belongs to one query: a new query starts on page 1.
  const [paging, setPaging] = useState({ queryKey, page: 1 })
  const page = paging.queryKey === queryKey ? paging.page : 1
  const setPage = (next: number) => setPaging({ queryKey, page: next })
  const { selecting, selected, toggleSelected, setSelecting, stopSelecting, clearSelected } =
    useEntrySelection()
  // Typing stays instant; filtering a long ledger renders at lower priority.
  const applied = useDeferredValue(query)

  const update = (patch: Partial<SearchQuery>) =>
    history.replaceState(null, '', transactionsHref(orderedRange({ ...query, ...patch })))

  const ctx = useMemo(
    () => ({
      accounts: data.accounts,
      banks: data.banks,
      categories: data.categories,
      budgetGroups: data.budgetGroups,
      payments: data.payments,
    }),
    [data],
  )
  const span = useMemo(() => ledgerSpan(data.entries, today.slice(0, 7)), [data.entries, today])
  const window = searchWindow(span, applied)
  const results = useMemo(
    () => projectWindow(data, window.from, window.to),
    [data, window.from, window.to],
  )
  const occurrences = useMemo(
    () => searchOccurrences(results, applied, ctx),
    [results, applied, ctx],
  )
  const chips = activeFilters(query, ctx).filter((c) => c.key !== 'text')
  const filtered = searchAccountIds(applied, data.accounts) !== null
  const pageCount = Math.max(1, Math.ceil(occurrences.length / PAGE_SIZE))
  const current = Math.min(page, pageCount)
  const visible = occurrences.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const anyFilter = query.text.trim() !== '' || chips.length > 0
  const totals = useMemo(() => searchTotals(occurrences), [occurrences])
  const bounds = useMemo(() => landingBounds(results, span), [results, span])

  const label = (id: string | null) => accountLabel(id, data.accounts, data.banks)
  const clearFilters = () => update({ ...EMPTY_SEARCH_QUERY, text: query.text })
  const clearChip = (key: ActiveFilter['key']) => {
    if (key === 'period') update({ from: '', to: '' })
    else if (key === 'sort') update({ sort: EMPTY_SEARCH_QUERY.sort })
    else update({ [key]: '' })
  }

  return (
    // One column that may shrink below its content: the list rows truncate
    // instead of widening the page on a phone.
    <>
      {/* Phones: the app bar shows the title and the create action floats. */}
      <PageHeader
        title="Transações"
        description={
          // Phones: the app bar carries the title; the summary stays for screen readers.
          <div className="max-md:sr-only">
            <Summary count={occurrences.length} totals={totals} />
          </div>
        }
        primaryAction={{
          label: 'Nova transação',
          icon: Plus,
          shortcut: 'N',
          onSelect: () => openNew(),
        }}
        tabs={
          <SearchInput
            containerClassName="w-full sm:w-80"
            value={query.text}
            onChange={(e) => update({ text: e.target.value })}
            placeholder="Buscar por descrição"
            aria-label="Buscar transações"
          />
        }
        toolbar={
          // Phones: empty (filters live on the app bar, portaled from here).
          <div className="flex items-center gap-2 max-md:hidden">
            {selecting && (
              <Button variant="secondary" size="sm" onClick={stopSelecting}>
                <ListChecks /> Concluir
              </Button>
            )}
            <SearchFiltersMenu
              data={data}
              query={query}
              chips={chips}
              today={today}
              range={pickerRange(bounds, today)}
              selecting={selecting}
              onToggleSelecting={() => (selecting ? stopSelecting() : setSelecting(true))}
              onChange={update}
              onClear={clearFilters}
            />
          </div>
        }
      />
      {chips.length > 0 && (
        // Phones change or clear filters only from the app bar menu (Claude app).
        <div className="flex flex-wrap items-center gap-2 max-md:hidden">
          {chips.map((chip) => (
            <FilterChip key={chip.key} chip={chip} onClear={() => clearChip(chip.key)} />
          ))}
          <Button variant="link" size="xs" onClick={clearFilters}>
            Limpar filtros
          </Button>
        </div>
      )}
      <List<Occurrence>
        items={visible}
        getKey={({ landing }, index) =>
          `${landing.entry.id}-${landing.month}-${landing.part?.id ?? 'whole'}-${index}`
        }
        empty={emptyList(
          anyFilter,
          data.accounts.length > 0,
          (kind) => openNew({ values: { kind } }),
          () => update(EMPTY_SEARCH_QUERY),
        )}
        pagination={{
          page: current,
          pageCount,
          onPageChange: setPage,
          labels: {
            root: 'Paginação',
            previous: 'Página anterior',
            next: 'Próxima página',
            page: (n) => `Página ${n}`,
          },
        }}
        renderItem={({ landing, valueCents }) => {
          const { entry } = landing
          const paid = paymentFor(landing, data.payments) !== undefined
          const date = shortDate(landing.month, landing.day)
          const category = data.categories.find((c) => c.id === entry.categoryId)?.name
          const account =
            entry.kind === 'transfer'
              ? `${label(entry.accountId)} → ${label(entry.toAccountId)}`
              : label(entry.accountId)
          const isSelected = selected.has(entry.id)
          const KindIcon = KIND_ICONS[entry.kind]
          return {
            leading: selecting ? (
              <Checkbox
                checked={isSelected}
                aria-label={`Selecionar ${entry.description}`}
                onCheckedChange={() => toggleSelected(entry.id)}
              />
            ) : (
              <>
                {/* Phones: the Claude app's icon tile; larger screens keep the group dot. */}
                <ListItemMedia aria-hidden className="md:hidden">
                  <KindIcon />
                </ListItemMedia>
                <span
                  aria-hidden
                  className={cn(
                    'size-2.5 shrink-0 rounded-xs max-md:hidden',
                    budgetGroupDot(entry.budgetGroup, data.budgetGroups),
                  )}
                />
              </>
            ),
            title: entry.description,
            badge: (
              <span className="hidden gap-1 sm:flex">
                {landing.part !== null && <Badge variant="outline">{landing.part.label}</Badge>}
                {entry.recurrence !== 'none' && (
                  <Badge variant="outline">
                    {installmentLabel(landing) ?? RECURRENCE_LABELS[entry.recurrence]}
                  </Badge>
                )}
              </span>
            ),
            description: (
              <>
                {/* Phones: one short line, date · account (Claude's project list). */}
                <span className="md:hidden">{[date, account].join(' · ')}</span>
                <span className="max-md:hidden">
                  {entry.fromBank && <BankMark className="mr-1" />}
                  {[entry.merchantName, account, category].filter(Boolean).join(' · ')}
                </span>
              </>
            ),
            meta: date,
            trailing:
              entry.kind === 'transfer' && !filtered ? (
                <span className="text-muted-foreground text-xs font-normal">interna</span>
              ) : (
                <Money cents={valueCents} tone />
              ),
            trailingHint: paid ? (
              <span className="max-md:hidden">{paidLabel(landing.amountCents)}</span>
            ) : undefined,
            // While selecting, the row is not a button: the checkbox is the control.
            onClick: selecting ? undefined : () => openEdit(targetFor(data, landing)),
          }
        }}
      />
      {selecting && (
        <SelectionBar
          entryIds={[...selected]}
          categories={data.categories}
          budgetGroups={data.budgetGroups}
          onClear={clearSelected}
        />
      )}
    </>
  )
}

/** What the empty list says: nothing matched (with a way out), no account to start with, or no transaction yet. */
/** The kinds offered as starting points when there is nothing yet. */
const STARTERS = [
  { kind: 'expense', title: 'Saída', description: 'Uma conta, compra ou assinatura.' },
  { kind: 'income', title: 'Entrada', description: 'Salário, recebimento ou reembolso.' },
  { kind: 'transfer', title: 'Transferência', description: 'Dinheiro entre as suas contas.' },
] as const

function emptyList(
  anyFilter: boolean,
  hasAccounts: boolean,
  start: (kind: (typeof STARTERS)[number]['kind']) => void,
  clear: () => void,
): EmptyStateProps {
  if (anyFilter) {
    return {
      title: 'Nenhuma transação corresponde a esses filtros.',
      action: { label: 'Limpar filtros', onClick: clear },
    }
  }
  if (!hasAccounts) {
    return {
      title: 'Nenhuma conta ainda',
      description: 'Crie uma conta para lançar a primeira entrada ou saída.',
      action: { label: 'Criar conta', href: '#configuracoes/contas' },
    }
  }
  return {
    title: 'Nenhuma transação ainda',
    description: 'Comece lançando a primeira entrada ou saída.',
    suggestionsLabel: 'Começar por',
    suggestions: STARTERS.map(({ kind, title, description }) => {
      const Icon = KIND_ICONS[kind]
      return { title, description, icon: <Icon aria-hidden />, onSelect: () => start(kind) }
    }),
  }
}

/**
 * Count and sum of what the filters left: the net first (what the selection
 * adds up to), then money in and out, right under the title.
 */
function Summary({ count, totals }: { count: number; totals: SearchTotals }) {
  return (
    // A polite live region: screen readers hear the new count and sums as filters change.
    <dl
      role="status"
      aria-label="Resumo"
      className="text-muted-foreground flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm"
    >
      <div className="flex gap-1">
        <dt className="sr-only">Quantidade</dt>
        <dd>
          {count} {count === 1 ? 'transação' : 'transações'}
        </dd>
      </div>
      <div className="flex gap-1.5 whitespace-nowrap">
        <dt>Saldo</dt>
        <dd>
          <Money cents={totals.netCents} tone className="font-semibold" />
        </dd>
      </div>
      <div className="flex gap-1.5 whitespace-nowrap">
        <dt>Entradas</dt>
        <dd>
          <Money cents={totals.incomeCents} tone />
        </dd>
      </div>
      <div className="flex gap-1.5 whitespace-nowrap">
        <dt>Saídas</dt>
        <dd>
          <Money cents={totals.expenseCents} tone />
        </dd>
      </div>
    </dl>
  )
}

function FilterChip({ chip, onClear }: { chip: ActiveFilter; onClear: () => void }) {
  return (
    <Button
      variant="secondary"
      size="xs"
      aria-label={`Remover filtro ${chip.label}`}
      onClick={onClear}
    >
      {chip.label}
      <X />
    </Button>
  )
}
