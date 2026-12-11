import { describe, expect, it } from 'vitest'
import { categoryMark, groupEmoji, isEmoji } from './category-emoji'

const categories = [
  { id: 'a', groupName: 'Mercado', emoji: null },
  { id: 'b', groupName: 'Mercado', emoji: '🛒' },
  { id: 'c', groupName: 'Livre', emoji: null },
]

describe('category emoji', () => {
  it('is the main category emoji, shared by the group', () => {
    expect(groupEmoji('Mercado', categories)).toBe('🛒')
    expect(groupEmoji('Livre', categories)).toBeNull()
  })

  it('marks uncategorized, emoji and plain rows', () => {
    expect(categoryMark(null, categories)).toEqual({ kind: 'none' })
    expect(categoryMark('gone', categories)).toEqual({ kind: 'none' })
    expect(categoryMark('a', categories)).toEqual({
      kind: 'emoji',
      emoji: '🛒',
      groupName: 'Mercado',
    })
    expect(categoryMark('c', categories)).toEqual({ kind: 'plain', groupName: 'Livre' })
  })

  it('accepts one emoji only', () => {
    expect(isEmoji('🛡️')).toBe(true)
    expect(isEmoji('👨‍👩‍👧')).toBe(true)
    expect(isEmoji('a')).toBe(false)
    expect(isEmoji('🛒🛒')).toBe(false)
    expect(isEmoji('')).toBe(false)
  })
})
