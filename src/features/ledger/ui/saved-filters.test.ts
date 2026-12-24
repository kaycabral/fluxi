import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { savedFilters, saveFilters, useRememberedFilters } from './saved-filters'

describe('saved filters', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('keeps the filters per screen and owner', () => {
    saveFilters('painel', 'u:s', 'banco=b1')
    expect(savedFilters('painel', 'u:s')).toBe('banco=b1')
    expect(savedFilters('painel', 'other')).toBeNull()
    expect(savedFilters('calendario', 'u:s')).toBeNull()
  })

  it('brings them back to the bare address only', () => {
    saveFilters('painel', 'u:s', 'banco=b1')
    const open = (url: string, owner?: string) => {
      history.replaceState(null, '', url)
      return renderHook(({ search }) => useRememberedFilters('painel', owner, search), {
        initialProps: { search: location.search.slice(1) },
      })
    }
    const { rerender } = open('/painel', 'u:s')
    expect(location.search).toBe('?banco=b1')
    // The menu again, with the screen already open.
    rerender({ search: 'banco=b1' })
    history.replaceState(null, '', '/painel')
    rerender({ search: '' })
    expect(location.search).toBe('?banco=b1')
    // A link with its own query wins; another page and an unknown owner are left alone.
    open('/painel?dinheiro=benefit', 'u:s')
    expect(location.search).toBe('?dinheiro=benefit')
    open('/orcamento', 'u:s')
    expect(location.search).toBe('')
    open('/painel').result.current('banco=b2')
    expect(location.search).toBe('')
    expect(savedFilters('painel', 'u:s')).toBe('banco=b1')
  })

  it('stays clear once cleared', () => {
    history.replaceState(null, '', '/painel')
    saveFilters('painel', 'u:s', 'banco=b1')
    const { result } = renderHook(() => useRememberedFilters('painel', 'u:s', ''))
    result.current('')
    history.replaceState(null, '', '/painel')
    renderHook(() => useRememberedFilters('painel', 'u:s', ''))
    expect(location.search).toBe('')
  })

  it('remembers nothing when the storage refuses', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => saveFilters('painel', 'u:s', '')).not.toThrow()
    expect(savedFilters('painel', 'u:s')).toBeNull()
  })
})
