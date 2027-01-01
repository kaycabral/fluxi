import { describe, expect, it, vi } from 'vitest'

type CallbackOptions = {
  defaultNext: string
  failurePath: string
  onError: (error: Error) => void
}

const mocks = vi.hoisted(() => ({
  options: null as CallbackOptions | null,
  warn: vi.fn(),
}))

vi.mock('@cbrl/log', () => ({ logger: { warn: mocks.warn } }))
vi.mock('@cbrl/supabase/routes', () => ({
  authCallbackRoute: (options: CallbackOptions) => {
    mocks.options = options
    return () => new Response(null, { status: 307 })
  },
}))

await import('./route')

describe('/auth/callback', () => {
  it('lands on the painel by default and sends failures back to the login', () => {
    expect(mocks.options?.defaultNext).toBe('/painel')
    expect(mocks.options?.failurePath).toBe('/login?error=auth')
  })

  it('logs a failed code exchange', () => {
    const error = new Error('bad code')
    mocks.options?.onError(error)
    expect(mocks.warn).toHaveBeenCalledWith('auth code exchange failed', { err: error })
  })
})
