import { describe, expect, it } from 'vitest'
import { accessStateOf } from './pluggy-access'

describe('accessStateOf', () => {
  it.each([
    [null, true, 'app'],
    [null, false, 'none'],
    ['active', true, 'active'],
    ['refused', true, 'refused'],
    // Its banks stay after the access is removed: still not the app's.
    ['removed', true, 'none'],
  ] as const)('%s, with connections: %s → %s', (stored, connections, state) => {
    expect(accessStateOf(stored, connections)).toBe(state)
  })
})
