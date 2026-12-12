import { EMPTY_SEARCH_QUERY } from '@/features/ledger/core/search'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveFilters, savedFilters } from './saved-filters'

describe('saved filters', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('keeps the filters per owner, never the search text', () => {
    saveFilters('u:s', { ...EMPTY_SEARCH_QUERY, text: 'luz', kind: 'expense' })
    expect(savedFilters('u:s')).toBe('tipo=expense')
    expect(savedFilters('other')).toBeNull()
  })

  it('remembers nothing when the storage refuses', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => saveFilters('u:s', EMPTY_SEARCH_QUERY)).not.toThrow()
    expect(savedFilters('u:s')).toBeNull()
  })
})
