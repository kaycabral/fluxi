import { describe, expect, it } from 'vitest'
import { NO_RECENT_SPACES, recentSpaces, rememberSpace, searchSpaces } from './space-switcher'

const spaces = [
  { id: 'p', name: 'Pessoal' },
  { id: 'c', name: 'Casa' },
  { id: 'f', name: 'Família' },
  { id: 'l', name: 'Loja' },
  { id: 'v', name: 'Viagem' },
]
const ids = (list: readonly { id: string }[]) => list.map((s) => s.id)

describe('recentSpaces', () => {
  it('starts with the first ones, always with the current one', () => {
    expect(ids(recentSpaces(spaces, NO_RECENT_SPACES, 'p'))).toEqual(['p', 'c', 'f'])
    expect(ids(recentSpaces(spaces, NO_RECENT_SPACES, 'v'))).toEqual(['p', 'c', 'v'])
  })

  it('drops the ones that no longer exist and tops up', () => {
    const recent = { shown: ['gone', 'l'], used: ['l'] }
    expect(ids(recentSpaces(spaces, recent, 'l'))).toEqual(['l', 'p', 'c'])
    expect(ids(recentSpaces(spaces, recent, 'gone'))).toEqual(['l', 'p', 'c'])
  })
})

describe('rememberSpace', () => {
  const start = { shown: ['p', 'c', 'f'], used: ['c', 'f', 'p'] }

  it('keeps the rows in place when switching among the shown ones', () => {
    expect(rememberSpace(start, spaces, 'c', 'f')).toEqual({
      shown: ['p', 'c', 'f'],
      used: ['f', 'c', 'p'],
    })
  })

  it('puts a hidden one at the end, over the least used, never the one just left', () => {
    expect(rememberSpace(start, spaces, 'c', 'v').shown).toEqual(['c', 'f', 'v'])
    const fresh = rememberSpace({ shown: ['p', 'c', 'f'], used: [] }, spaces, 'f', 'v')
    expect(fresh.shown).toEqual(['p', 'f', 'v'])
  })
})

describe('searchSpaces', () => {
  it('ignores accents and case', () => {
    expect(ids(searchSpaces(spaces, 'FAMI'))).toEqual(['f'])
    expect(ids(searchSpaces(spaces, 'familia'))).toEqual(['f'])
    expect(searchSpaces(spaces, '')).toHaveLength(5)
    expect(searchSpaces(spaces, 'xyz')).toEqual([])
  })
})
