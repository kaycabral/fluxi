import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useGoogleSignIn } from './use-google-sign-in'

type Options = { next: string; onError?: (error: Error) => void }

let configured = true

vi.mock('@cbrl/supabase', () => ({
  isSupabaseConfigured: () => configured,
}))

const startSignIn = vi.fn<() => Promise<void>>()
const hookOptions = vi.fn<(options: Options) => void>()
vi.mock('@cbrl/supabase/react', () => ({
  useGoogleSignIn: (options: Options) => {
    hookOptions(options)
    return { signIn: startSignIn, pending: false }
  },
}))

const toastError = vi.fn<(message: string) => void>()
vi.mock('sonner', () => ({
  toast: {
    error: (message: string) => {
      toastError(message)
    },
  },
}))

describe('useGoogleSignIn', () => {
  afterEach(() => {
    vi.resetAllMocks()
    configured = true
  })

  it('starts the Google sign-in landing on the given page', async () => {
    const { result } = renderHook(() => useGoogleSignIn('/calendario'))
    await act(() => result.current.signIn())

    expect(hookOptions.mock.lastCall?.[0].next).toBe('/calendario')
    expect(startSignIn).toHaveBeenCalledOnce()
  })

  it('does not start OAuth when Supabase is not configured', async () => {
    configured = false

    const { result } = renderHook(() => useGoogleSignIn('/painel'))
    await act(() => result.current.signIn())

    expect(startSignIn).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('Login indisponível'))
  })

  it('tells the user when Google fails', () => {
    renderHook(() => useGoogleSignIn('/painel'))
    hookOptions.mock.lastCall?.[0].onError?.(new Error('boom'))

    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('Google'))
  })

  describe('in development', () => {
    const assign = vi.fn<(url: string) => void>()

    afterEach(() => {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    })

    function devMode(ok: boolean) {
      vi.stubEnv('NODE_ENV', 'development')
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(new Response(null, { status: ok ? 200 : 404 }))),
      )
      vi.stubGlobal('location', { assign })
    }

    it('signs in as the seeded user and opens next', async () => {
      devMode(true)
      const { result } = renderHook(() => useGoogleSignIn('/calendario'))
      await act(() => result.current.signIn())

      expect(assign).toHaveBeenCalledWith('/calendario')
      expect(startSignIn).not.toHaveBeenCalled()
    })

    it('falls back to Google when the test sign-in route is off', async () => {
      devMode(false)
      const { result } = renderHook(() => useGoogleSignIn('/painel'))
      await act(() => result.current.signIn())

      expect(startSignIn).toHaveBeenCalledOnce()
    })
  })
})
