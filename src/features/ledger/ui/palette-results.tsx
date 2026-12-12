'use client'

import { shortAccountLabel } from '@/features/ledger/core/account-filter'
import {
  EMPTY_SEARCH_QUERY,
  landingDay,
  ledgerSpan,
  quickResults,
  searchOccurrences,
} from '@/features/ledger/core/search'
import { projectWindow, targetFor, type LedgerData } from '@/features/ledger/core/view'
import { CommandGroup, CommandItem } from '@cbrl/design'
import { useMemo } from 'react'
import { CategoryIcon } from './category-icon'
import { useLedgerUi } from './ledger-shell'
import { Money } from './money'

/** How many transactions the palette lists before "Buscar em transações". */
export const PALETTE_RESULTS = 6

/** `2026-12-05` → `05/12/26`. */
function shortDay(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
}

/**
 * The transactions matching `term` inside the ⌘K palette (same search as
 * "Transações": accents and case ignored, merchant and counterparty too);
 * picking one opens its editor right there.
 */
export function PaletteResults({
  ledger,
  term,
  onPick,
}: {
  ledger: { data: LedgerData; today: string }
  term: string
  onPick: () => void
}) {
  const { openEdit } = useLedgerUi()
  const { data, today } = ledger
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
  if (results.length === 0) return null
  return (
    <CommandGroup heading="Transações" forceMount>
      {results.map(({ landing, valueCents }) => {
        const { entry } = landing
        const day = landingDay(landing)
        return (
          <CommandItem
            key={`${entry.id}:${landing.competence}:${landing.part?.id ?? ''}`}
            value={`tx ${entry.id} ${landing.competence} ${landing.part?.id ?? ''}`}
            forceMount
            onSelect={() => {
              onPick()
              openEdit(targetFor(data, landing))
            }}
          >
            <CategoryIcon
              categoryId={entry.categoryId}
              kind={entry.kind}
              categories={data.categories}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{entry.description}</span>
              <span className="text-muted-foreground truncate text-xs">
                {shortDay(day)} · {shortAccountLabel(entry.accountId, data.accounts, data.banks)}
              </span>
            </span>
            <Money cents={valueCents} tone className="text-sm" />
          </CommandItem>
        )
      })}
    </CommandGroup>
  )
}
