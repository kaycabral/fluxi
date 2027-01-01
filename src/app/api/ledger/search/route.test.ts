import { EMPTY_SEARCH_QUERY } from '@/features/ledger/core/search'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { POST } from './route'

const SCOPE = { userId: 'u1', spaceId: 's1' }
const getServerScope = vi.fn<() => Promise<typeof SCOPE | null>>()
const loadSearch =
  vi.fn<(...args: unknown[]) => Promise<{ ok: true; data: unknown } | { ok: false }>>()
vi.mock('@/features/spaces/adapters/scope', () => ({ getServerScope: () => getServerScope() }))
vi.mock('@/lib/viewer-day', () => ({ viewerToday: () => Promise.resolve('2026-12-28') }))
vi.mock('@/features/ledger/adapters/views', () => ({
  loadSearch: (...args: unknown[]) => loadSearch(...args),
}))

const post = (query: string) =>
  POST(
    new Request('http://x/api/ledger/search', { method: 'POST', body: new URLSearchParams(query) }),
  )

afterEach(() => vi.clearAllMocks())

describe('POST /api/ledger/search', () => {
  it("searches the session's space, never cached, dropping bad filters", async () => {
    getServerScope.mockResolvedValue(SCOPE)
    loadSearch.mockResolvedValue({ ok: true, data: { entries: [] } })
    const response = await post('q=p%C3%A3o&tipo=expense&status=nope')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ entries: [], parts: [] })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(loadSearch).toHaveBeenCalledWith(
      SCOPE,
      { ...EMPTY_SEARCH_QUERY, text: 'pão', kind: 'expense' },
      '2026-12-28',
    )
  })

  it('refuses without a session, and says when the backend is out', async () => {
    getServerScope.mockResolvedValue(null)
    expect((await post('q=x')).status).toBe(401)
    expect(loadSearch).not.toHaveBeenCalled()
    getServerScope.mockResolvedValue(SCOPE)
    loadSearch.mockResolvedValue({ ok: false })
    expect((await post('q=x')).status).toBe(503)
  })
})
