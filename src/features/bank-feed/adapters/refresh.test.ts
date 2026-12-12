import { describe, expect, it, vi } from 'vitest'
import type { PluggyClient } from './pluggy.client'
import { refreshItems } from './sync'

function fakePluggy(accepts: Record<string, boolean>, statuses: Record<string, string[]>) {
  const getItem = vi.fn((itemId: string) => {
    const queue = statuses[itemId] ?? ['UPDATED']
    const status = queue.length > 1 ? (queue.shift() ?? 'UPDATED') : (queue[0] ?? 'UPDATED')
    return Promise.resolve({ id: itemId, status })
  })
  const pluggy: PluggyClient = {
    updateItem: (itemId) => Promise.resolve(accepts[itemId] ?? false),
    getItem,
    listAccounts: () => Promise.resolve([]),
    listTransactions: () => Promise.resolve([]),
    getIdentity: () => Promise.resolve(null),
  }
  return { pluggy, getItem }
}

describe('refreshItems', () => {
  it('asks every item and waits only for the accepted ones to finish', async () => {
    const { pluggy, getItem } = fakePluggy(
      { a: true, b: false },
      { a: ['UPDATING', 'UPDATING', 'UPDATED'] },
    )
    const sleep = vi.fn(() => Promise.resolve())
    expect(await refreshItems(pluggy, ['a', 'b'], { sleep })).toBe(1)
    expect(sleep).toHaveBeenCalledTimes(3)
    expect(getItem.mock.calls.every(([id]) => id === 'a')).toBe(true)
  })

  it('gives up waiting after the limit', async () => {
    const { pluggy } = fakePluggy({ a: true }, { a: ['UPDATING'] })
    const sleep = vi.fn(() => Promise.resolve())
    expect(await refreshItems(pluggy, ['a'], { sleep, maxMs: 15_000 })).toBe(1)
    expect(sleep).toHaveBeenCalledTimes(3)
  })

  it('does not wait when Pluggy refuses every item', async () => {
    const { pluggy } = fakePluggy({}, {})
    const sleep = vi.fn(() => Promise.resolve())
    expect(await refreshItems(pluggy, ['a', 'b'], { sleep })).toBe(0)
    expect(sleep).not.toHaveBeenCalled()
  })
})
