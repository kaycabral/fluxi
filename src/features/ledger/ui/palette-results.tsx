'use client'

import {
  EMPTY_SEARCH_QUERY,
  landingDay,
  ledgerSpan,
  quickResults,
  searchOccurrences,
  searchRequestOf,
} from '@/features/ledger/core/search'
import { displayName } from '@/features/ledger/core/text-case'
import { ledgerOf, projectWindow, targetFor } from '@/features/ledger/core/view'
import { CommandGroup, CommandItem } from '@cbrl/design'
import { useMemo } from 'react'
import { EntryAccounts } from './account-mark'
import { EntryMark } from './entry-mark'
import { HistoryStatus } from './history-status'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'
import { useLedgerSearch } from './use-ledger-search'

/** How many transactions the palette lists before "Buscar em transações". */
export const PALETTE_RESULTS = 6

/** Ms after the last key before the database is asked. */
const TYPING_PAUSE = 250

/** `2026-12-05` → `05/12/26`. */
function shortDay(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
}

/**
 * The transactions matching `term` inside the ⌘K palette (same search as
 * "Transações", answered by the database over the whole ledger); picking one
 * opens its editor right there.
 */
export function PaletteResults({ term, onPick }: { term: string; onPick: () => void }) {
  const { openEdit, refs } = useLedgerUi()
  const { today } = refs
  const { found, failed, retry } = useLedgerSearch(
    searchRequestOf({ ...EMPTY_SEARCH_QUERY, text: term }),
    refs,
    TYPING_PAUSE,
  )
  const data = useMemo(
    () =>
      ledgerOf(
        found ?? {
          entries: [],
          overrides: [],
          payments: [],
          connectedAccountIds: [],
        },
        refs,
        today,
      ),
    [found, refs, today],
  )
  const months = useMemo(() => {
    const span = ledgerSpan(data.entries, today.slice(0, 7))
    return projectWindow(data, span.from, span.to)
  }, [data, today])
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
  const results = useMemo(
    () =>
      quickResults(
        searchOccurrences(months, { ...EMPTY_SEARCH_QUERY, text: term }, ctx),
        today,
        PALETTE_RESULTS,
      ),
    [months, term, ctx, today],
  )
  if (found === null) {
    return (
      <div className="px-4 py-2">
        <HistoryStatus failed={failed} onRetry={retry} label="Buscando transações…" />
      </div>
    )
  }
  if (results.length === 0) {
    return (
      <p role="status" className="text-muted-foreground px-4 py-2 text-sm">
        Nenhuma transação encontrada.
      </p>
    )
  }
  return (
    <CommandGroup heading="Transações" forceMount>
      {results.map(({ landing, valueCents }) => {
        const { entry } = landing
        const day = landingDay(landing)
        return (
          <CommandItem
            key={`${entry.id}:${landing.competence}`}
            value={`tx ${entry.id} ${landing.competence}`}
            forceMount
            onSelect={() => {
              onPick()
              openEdit(targetFor(data, landing))
            }}
          >
            <EntryMark entry={entry} data={data} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{displayName(entry.description)}</span>
              <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
                {shortDay(day)}
                <EntryAccounts size="line" entry={entry} data={data} />
              </span>
            </span>
            <Money cents={valueCents} signed className="text-sm" />
          </CommandItem>
        )
      })}
    </CommandGroup>
  )
}
