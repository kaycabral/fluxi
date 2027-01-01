import { afterEach, describe, expect, it, vi } from 'vitest'

const warn = vi.fn<(...a: unknown[]) => void>()
const error = vi.fn<(...a: unknown[]) => void>()
let onReport: (violation: Record<string, string>) => void = () => undefined
let onError: (err: unknown) => void = () => undefined
vi.mock('@cbrl/log', () => ({
  logger: { warn: (...a: unknown[]) => warn(...a), error: (...a: unknown[]) => error(...a) },
}))
vi.mock('@/lib/db', () => ({ pingDatabase: vi.fn() }))
vi.mock('@cbrl/next/server', () => ({
  cspReportRoute: (options: { onReport: typeof onReport }) => {
    onReport = options.onReport
  },
  healthRoute: (options: { onError: typeof onError }) => {
    onError = options.onError
  },
  versionRoute: (version: string | undefined) => version,
}))

afterEach(() => vi.clearAllMocks())

describe('API routes', () => {
  it('logs CSP violations as warnings', async () => {
    await import('./csp-report/route')
    onReport({ blockedUri: 'https://x.test' })
    expect(warn).toHaveBeenCalledWith('csp violation', { blockedUri: 'https://x.test' })
  })

  it('serves the build it was made from', async () => {
    vi.stubEnv('NEXT_PUBLIC_COMMIT_SHA', 'abc')
    expect(await import('./version/route')).toMatchObject({ GET: 'abc' })
    vi.unstubAllEnvs()
  })

  it('logs a failed health ping as an error', async () => {
    await import('./health/route')
    const err = new Error('down')
    onError(err)
    expect(error).toHaveBeenCalledWith('health ping failed', { err })
  })
})
