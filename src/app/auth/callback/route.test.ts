import { describe, expect, it, vi } from 'vitest'

type CallbackOptions = {
  defaultNext: string
  failurePath: string
  onSession: (user: { created_at: string }) => Promise<void>
  onError: (error: Error) => void
}

const mocks = vi.hoisted(() => ({
  options: null as CallbackOptions | null,
  warn: vi.fn(),
  markNewAccount: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/features/account/adapters/new-account', () => ({
  markNewAccount: mocks.markNewAccount,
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

  it('marks an account that was just created', async () => {
    await mocks.options?.onSession({ created_at: '2027-01-01T12:00:00Z' })
    expect(mocks.markNewAccount).toHaveBeenCalledWith('2027-01-01T12:00:00Z')
  })

  it('logs a failed code exchange', () => {
    const error = new Error('bad code')
    mocks.options?.onError(error)
    expect(mocks.warn).toHaveBeenCalledWith('auth code exchange failed', { err: error })
  })
})
