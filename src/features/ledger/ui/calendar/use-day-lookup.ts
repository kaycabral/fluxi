'use client'

import { decisionAccountIds } from '@/features/ledger/core/account-filter'
import { createDayLookup, type DayLookup } from '@/features/ledger/core/phone-calendar'
import {
  activeFilters,
  landingMatches,
  searchAccountIds,
  type SearchQuery,
} from '@/features/ledger/core/search'
import type { LedgerData, Timeline } from '@/features/ledger/core/view'
import { useMemo } from 'react'

/** The days of any month under the filters, for the screens that scroll through them. */
export function useDayLookup(
  data: LedgerData,
  timeline: Timeline,
  query: SearchQuery,
  today: string,
): DayLookup {
  return useMemo(
    () =>
      createDayLookup({
        data,
        timeline,
        ids: searchAccountIds(query, data.accounts) ?? decisionAccountIds('', data.accounts),
        today,
        keep:
          activeFilters(query, data).length > 0
            ? (landing) => landingMatches(landing, query, data)
            : null,
      }),
    [data, timeline, query, today],
  )
}
