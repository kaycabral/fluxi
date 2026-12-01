import { afterEach, describe, expect, it, vi } from 'vitest'

const warn = vi.fn()
const error = vi.fn()
vi.mock('@cbrl/log', () => ({
  logger: { warn: (...a: unknown[]) => warn(...a), error: (...a: unknown[]) => error(...a) },
}))
vi.mock('@/lib/db', () => ({ fluxiDb: { ping: vi.fn() } }))
vi.mock('@cbrl/next/server', () => ({
  cspReportRoute: (options: unknown) => options,
  healthRoute: (options: unknown) => options,
}))

afterEach(() => vi.clearAllMocks())

describe('API routes', () => {
  it('logs CSP violations as warnings', async () => {
    const { POST } = await import('./csp-report/route')
    const route = POST as unknown as { onReport: (v: Record<string, string>) => void }
    route.onReport({ blockedUri: 'https://x.test' })
    expect(warn).toHaveBeenCalledWith('csp violation', { blockedUri: 'https://x.test' })
  })

  it('logs a failed health ping as an error', async () => {
    const { GET } = await import('./health/route')
    const route = GET as unknown as { onError: (e: unknown) => void }
    const err = new Error('down')
    route.onError(err)
    expect(error).toHaveBeenCalledWith('health ping failed', { err })
  })
})
