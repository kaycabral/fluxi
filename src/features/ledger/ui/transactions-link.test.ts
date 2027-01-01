import { EMPTY_SEARCH_QUERY } from '@/features/ledger/core/search'
import { expect, it } from 'vitest'
import { transactionsHref } from './transactions-link'

it('opens the list of days from where the period starts', () => {
  const href = transactionsHref({ ...EMPTY_SEARCH_QUERY, from: '2026-11-01' })
  expect(href).toContain('modo=programacao')
  expect(href).toContain('data=2026-11-01')
  expect(transactionsHref(EMPTY_SEARCH_QUERY)).not.toContain('data=')
})

it('opens the search when there is a text', () => {
  expect(transactionsHref({ ...EMPTY_SEARCH_QUERY, text: 'pão' })).toContain('q=p')
})
