'use client'

import { shortAccountLabel } from '@/features/ledger/core/account-filter'
import { dayHeading } from '@/features/ledger/core/format'
import { loadedFrom } from '@/features/ledger/core/history'
import { budgetGroupTint, paidLabel, RECURRENCE_LABELS } from '@/features/ledger/core/labels'
import type { Month } from '@/features/ledger/core/month'
import { paymentFor } from '@/features/ledger/core/payments'
import {
  activeFilters,
  EMPTY_SEARCH_QUERY,
  landingBounds,
  landingDay,
  ledgerSpan,
  orderedRange,
  parseSearchParams,
  pickerRange,
  searchAccountIds,
  searchOccurrences,
  searchWindow,
  splitAtToday,
  type Occurrence,
  type SearchQuery,
} from '@/features/ledger/core/search'
import { counterpartyOf } from '@/features/ledger/core/types'
import {
  installmentLabel,
  projectWindow,
  targetFor,
  type LedgerData,
} from '@/features/ledger/core/view'
import { setUrlQuery, useUrlQuery } from '@/hooks/use-url-query'
import {
  Badge,
  Button,
  Checkbox,
  cn,
  List,
  PageHeader,
  Tabs,
  TabsCount,
  TabsList,
  TabsTrigger,
  ToolbarSearch,
  type EmptyStateProps,
} from '@cbrl/design'
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, ListChecks, Plus, Repeat } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { BankMark } from './bank-mark'
import { CategoryIcon } from './category-icon'
import { HistoryStatus } from './history-status'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'
import { savedFilters, saveFilters } from './saved-filters'
import { SearchFiltersMenu } from './search-filters-menu'
import { SelectionBar, useEntrySelection } from './selection-bar'
import { TRANSACTIONS_PATH, transactionsHref } from './transactions-link'
import { useLedgerHistory } from './use-ledger-history'

const PAGE_SIZE = 50

const KIND_ICONS = {
  income: ArrowDownLeft,
  expense: ArrowUpRight,
  transfer: ArrowLeftRight,
} as const

/** Older than any ledger: the list reads the whole history, block by block. */
const EVERYTHING: Month = '1900-01'

type Props = {
  /** The ledger from the last months on; the older ones follow in the background. */
  data: LedgerData
  /** `YYYY-MM-DD`. */
  today: string
  /** Whose filters these are (user and space): they are remembered per owner. */
  filtersOwner?: string
}

/**
 * "Transações": every occurrence of the ledger as a flat list, like a bank
 * statement: from today back, newest first, with what comes next under
 * "Próximas" (a chosen period shows as it is, uncut). A live search box and the
 * other filters behind a "Filtros" button. Runs on the client over the loaded
 * ledger, which grows back to the first transaction behind the screen; the query lives in the URL
 * (`SEARCH_PARAMS`), replaced in place: no history entry, no server request.
 */
export function SearchView({ data: opened, today, filtersOwner }: Props) {
  const history = useLedgerHistory(opened, EVERYTHING)
  // Older months join at lower priority: they never hold back typing or a click.
  const data = useDeferredValue(history.data)
  const { openEdit, openNew } = useLedgerUi()
  const queryKey = useUrlQuery(TRANSACTIONS_PATH)
  const query = useMemo(() => parseSearchParams(new URLSearchParams(queryKey)), [queryKey])
  // The page number belongs to one query: a new query starts on page 1.
  const [paging, setPaging] = useState({ queryKey, page: 1 })
  const page = paging.queryKey === queryKey ? paging.page : 1
  const setPage = (next: number) => setPaging({ queryKey, page: next })
  const { selecting, selected, toggleSelected, setSelecting, stopSelecting, clearSelected } =
    useEntrySelection()
  // Typing stays instant; filtering a long ledger renders at lower priority.
  const applied = useDeferredValue(query)

  const update = (patch: Partial<SearchQuery>) => {
    const next = orderedRange({ ...query, ...patch })
    if (filtersOwner !== undefined) saveFilters(filtersOwner, next)
    setUrlQuery(transactionsHref(next), 'replace')
  }

  // Coming back to a bare "Transações" (the menu, another page) brings the
  // saved filters back into the URL; a link that carries its own query wins.
  useEffect(() => {
    if (filtersOwner === undefined || globalThis.location.search !== '') return
    const saved = savedFilters(filtersOwner)
    if (saved) setUrlQuery(`${TRANSACTIONS_PATH}?${saved}`, 'replace')
  }, [filtersOwner])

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
  const span = useMemo(() => {
    const whole = ledgerSpan(data.entries, today.slice(0, 7))
    const since = data.history?.since
    // Months still being read would list only part of what happened in them.
    return since === undefined || loadedFrom(data, whole.from) ? whole : { ...whole, from: since }
  }, [data, today])
  const wanted = searchWindow(span, applied)
  const window = { ...wanted, from: loadedFrom(data, wanted.from) ? wanted.from : span.from }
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
  const hasPeriod = applied.from !== '' || applied.to !== ''
  const { past, ahead } = useMemo(() => splitAtToday(occurrences, today), [occurrences, today])
  const tab = applied.when === 'proximas' ? 'ahead' : 'past'
  const listed = hasPeriod ? occurrences : { past, ahead }[tab]
  const pageCount = Math.max(1, Math.ceil(listed.length / PAGE_SIZE))
  const current = Math.min(page, pageCount)
  const visible = listed.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const anyFilter = query.text.trim() !== '' || chips.length > 0
  const bounds = useMemo(() => {
    const found = landingBounds(results, span)
    // The pickers reach the first transaction even before its month arrives.
    const first = data.history?.first ?? null
    return found !== null && first !== null && `${first}-01` < found.first
      ? { ...found, first: `${first}-01` }
      : found
  }, [results, span, data.history])
  // Older months still to come matter when they could add to what is on screen:
  // while searching or filtering, on the last page, or with a period before them.
  const incomplete =
    !loadedFrom(data, applied.from === '' ? EVERYTHING : applied.from.slice(0, 7)) &&
    (hasPeriod || tab === 'past') &&
    (anyFilter || current === pageCount)

  const label = (id: string | null) => shortAccountLabel(id, data.accounts, data.banks)
  const clearFilters = () => update({ ...EMPTY_SEARCH_QUERY, text: query.text, when: query.when })

  return (
    // One column that may shrink below its content: the list rows truncate
    // instead of widening the page on a phone.
    <>
      {/* Phones: the app bar shows the title and the create action floats. */}
      <PageHeader
        title="Transações"
        primaryAction={{
          label: 'Nova transação',
          icon: Plus,
          shortcut: 'N',
          onSelect: () => openNew(),
          disabled: data.accounts.length === 0,
          disabledReason: 'Crie uma conta primeiro',
        }}
        toolbar={
          <>
            <ToolbarSearch
              value={query.text}
              onSearch={(text) => update({ text })}
              placeholder="Buscar por descrição"
              label="Buscar transações"
            />
            {/* Phones: filters live on the app bar, portaled from here. */}
            <div className="flex items-center gap-2 max-md:hidden">
              {selecting && (
                <Button variant="secondary" onClick={stopSelecting}>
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
          </>
        }
      />
      {(!hasPeriod || incomplete) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          {!hasPeriod && (
            <Tabs
              value={query.when === 'proximas' ? 'ahead' : 'past'}
              onValueChange={(next) => update({ when: next === 'ahead' ? 'proximas' : '' })}
            >
              <TabsList variant="line" aria-label="Transações">
                <TabsTrigger value="past">Até hoje</TabsTrigger>
                <TabsTrigger value="ahead">
                  Próximas <TabsCount>{ahead.length}</TabsCount>
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {incomplete && (
            <HistoryStatus
              failed={history.failed}
              onRetry={history.retry}
              label={anyFilter ? 'Buscando nas mais antigas…' : 'Carregando as mais antigas…'}
            />
          )}
        </div>
      )}
      <List<Occurrence>
        items={visible}
        getKey={({ landing }, index) =>
          `${landing.entry.id}-${landing.month}-${landing.part?.id ?? 'whole'}-${index}`
        }
        empty={
          incomplete
            ? {
                title: history.failed
                  ? 'Faltam as transações mais antigas'
                  : 'Buscando nas mais antigas…',
              }
            : emptyList({
                anyFilter,
                hasAccounts: data.accounts.length > 0,
                otherTab:
                  hasPeriod || occurrences.length === 0
                    ? null
                    : { tab, open: () => update({ when: tab === 'past' ? 'proximas' : '' }) },
                start: (kind) => openNew({ values: { kind } }),
                clear: () => update(EMPTY_SEARCH_QUERY),
              })
        }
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
        section={({ landing }) => {
          const day = landingDay(landing)
          return { key: day, label: dayHeading(day, today) }
        }}
        renderItem={({ landing, valueCents }) => {
          const { entry } = landing
          const paid = paymentFor(landing, data.payments) !== undefined
          const category = data.categories.find((c) => c.id === entry.categoryId)?.name
          const account =
            entry.kind === 'transfer'
              ? `${label(entry.accountId)} → ${label(entry.toAccountId)}`
              : label(entry.accountId)
          const isSelected = selected.has(entry.id)
          return {
            leading: selecting ? (
              <Checkbox
                checked={isSelected}
                aria-label={`Selecionar ${entry.description}`}
                onCheckedChange={() => toggleSelected(entry.id)}
              />
            ) : (
              <CategoryIcon
                categoryId={entry.categoryId}
                kind={entry.kind}
                categories={data.categories}
              />
            ),
            // Phones hide the badges: a discreet mark after the title says it
            // repeats (the installment number for an installment).
            title: (
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate">{entry.description}</span>
                <RecurrenceMark landing={landing} />
              </span>
            ),
            linkLabel: entry.description,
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
            // The day heads its section. Phones stack the account (with the
            // bank mark) and the who/what-for on lines of their own; wider
            // screens show the account in its own column.
            description: (
              <MetaLine
                fromBank={entry.fromBank}
                // A category says enough: the company or person only fills
                // the line while there is none (no two names competing).
                parts={[category ?? counterpartyOf(entry)]}
                account={account}
              />
            ),
            meta: <AccountLabel fromBank={entry.fromBank} account={account} className="w-44" />,
            // Phones: the value takes its own line, so the title and the
            // description use the whole width.
            stackTrailing: true,
            // Wider screens: the value takes a fixed width, "interna" included,
            // so the account column lines up on every row.
            trailing: (
              <span className="sm:inline-block sm:min-w-28 sm:text-right">
                {entry.kind === 'transfer' && !filtered ? (
                  <span className="text-muted-foreground text-xs font-normal">interna</span>
                ) : (
                  <Money cents={valueCents} tone />
                )}
              </span>
            ),
            trailingHint: paid ? (
              <span className="max-md:hidden">{paidLabel(landing.amountCents)}</span>
            ) : undefined,
            tint: budgetGroupTint(entry.budgetGroup, data.budgetGroups),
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

/**
 * A row's second line: the bank mark (centred on the text), then the parts
 * joined by `·`; the account closes it on phones only (wider screens show it
 * in the row's meta column), or stands alone when there is nothing else.
 */
function MetaLine({
  fromBank,
  parts,
  account,
}: {
  fromBank: boolean
  parts: readonly (string | null | undefined)[]
  account: string
}) {
  const shown = parts.filter((p): p is string => typeof p === 'string' && p !== '')
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <AccountLabel fromBank={fromBank} account={account} className="md:hidden" />
      {shown.length > 0 && <span className="min-w-0 truncate">{shown.join(' · ')}</span>}
    </span>
  )
}

/**
 * Phones only (wider screens show the badge): a repeating entry's mark after
 * its title, a small repeat icon, or the installment number ("3/10").
 */
function RecurrenceMark({ landing }: { landing: Occurrence['landing'] }) {
  const { recurrence } = landing.entry
  if (recurrence === 'none') return null
  const installment = installmentLabel(landing)
  const label = installment === null ? RECURRENCE_LABELS[recurrence] : `Parcela ${installment}`
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="text-muted-foreground inline-flex shrink-0 items-center text-xs font-normal tabular-nums md:hidden"
    >
      {installment ?? <Repeat aria-hidden className="size-3.5" />}
    </span>
  )
}

/** The account a row lands on, led by the bank mark when it came from the bank feed. */
function AccountLabel({
  fromBank,
  account,
  className,
}: {
  fromBank: boolean
  account: string
  className?: string
}) {
  return (
    // Inline, so the mark sits on the text's baseline rather than the line box.
    <span className={cn('block min-w-0 truncate', className)}>
      {fromBank && <BankMark className="mr-1" />}
      {account}
    </span>
  )
}

/** What the empty list says: nothing matched (with a way out), no account to start with, or no transaction yet. */
/** The kinds offered as starting points when there is nothing yet. */
const STARTERS = [
  { kind: 'expense', title: 'Saída', description: 'Uma conta, compra ou assinatura.' },
  { kind: 'income', title: 'Entrada', description: 'Salário, recebimento ou reembolso.' },
  { kind: 'transfer', title: 'Transferência', description: 'Dinheiro entre as suas contas.' },
] as const

function emptyList({
  anyFilter,
  hasAccounts,
  otherTab,
  start,
  clear,
}: {
  anyFilter: boolean
  hasAccounts: boolean
  /** This tab is empty but the other one is not: the way there. */
  otherTab: { tab: 'past' | 'ahead'; open: () => void } | null
  start: (kind: (typeof STARTERS)[number]['kind']) => void
  clear: () => void
}): EmptyStateProps {
  if (otherTab !== null) {
    return otherTab.tab === 'past'
      ? {
          title: anyFilter ? 'Nada até hoje com esses filtros.' : 'Nada até hoje.',
          action: { label: 'Ver próximas', onClick: otherTab.open },
        }
      : {
          title: anyFilter ? 'Nada pela frente com esses filtros.' : 'Nada pela frente.',
          action: { label: 'Ver até hoje', onClick: otherTab.open },
        }
  }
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
      action: { label: 'Nova conta', href: '#configuracoes/contas' },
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
