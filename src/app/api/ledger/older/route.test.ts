import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const SCOPE = { userId: 'u1', spaceId: 's1' }
const getServerScope = vi.fn<() => Promise<typeof SCOPE | null>>()
const loadOlderBlock =
  vi.fn<(...args: unknown[]) => Promise<{ ok: true; data: unknown } | { ok: false }>>()
vi.mock('@/features/spaces/adapters/scope', () => ({ getServerScope: () => getServerScope() }))
vi.mock('@/features/ledger/adapters/views', () => ({
  loadOlderBlock: (...args: unknown[]) => loadOlderBlock(...args),
}))
vi.mock('@/lib/viewer-day', () => ({ viewerToday: () => Promise.resolve('2026-12-15') }))

const get = (query: string) => GET(new Request(`http://x/api/ledger/older?${query}`))

afterEach(() => vi.clearAllMocks())

describe('GET /api/ledger/older', () => {
  it('reads the block of the session, never cached', async () => {
    getServerScope.mockResolvedValue(SCOPE)
    loadOlderBlock.mockResolvedValue({ ok: true, data: { before: '2026-11' } })
    const response = await get('from=2026-01&before=2026-11')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ before: '2026-11' })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(loadOlderBlock).toHaveBeenCalledWith(SCOPE, '2026-01', '2026-11')
  })

  it.each([
    '',
    'from=2026-01',
    'from=nope&before=2026-11',
    'from=2026-11&before=2026-11',
    'from=2024-01&before=2026-11',
    'from=2026-11&before=2027-01',
  ])('refuses the window "%s"', async (query) => {
    getServerScope.mockResolvedValue(SCOPE)
    expect((await get(query)).status).toBe(400)
    expect(loadOlderBlock).not.toHaveBeenCalled()
  })

  it('refuses without a session, and says when the backend is out', async () => {
    getServerScope.mockResolvedValue(null)
    expect((await get('from=2026-01&before=2026-11')).status).toBe(401)
    getServerScope.mockResolvedValue(SCOPE)
    loadOlderBlock.mockResolvedValue({ ok: false })
    expect((await get('from=2026-01&before=2026-11')).status).toBe(503)
  })
})
