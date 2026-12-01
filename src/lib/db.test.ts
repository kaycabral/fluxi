// @vitest-environment node
import type { SessionUser } from '@cbrl/supabase'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const anonClient = { kind: 'anon', rpc: vi.fn() }
  const sessionClient = { kind: 'session' }
  return {
    anonClient,
    sessionClient,
    config: vi.fn<() => { url: string; key: string } | null>(),
    createClient: vi.fn(
      (_url: string, _key: string, _options: { accessToken: () => Promise<string | null> }) =>
        anonClient,
    ),
    createServerClient: vi.fn<() => Promise<object | null>>(),
    getServerUser: vi.fn<() => Promise<SessionUser | null>>(),
    connection: vi.fn(() => Promise.resolve()),
    getProfile: vi.fn(),
  }
})

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ connection: () => mocks.connection() }))
vi.mock('@/db', () => ({ getProfile: mocks.getProfile }))
vi.mock('@/lib/auth/server', () => ({ getServerUser: () => mocks.getServerUser() }))
vi.mock('@cbrl/supabase', () => ({ supabasePublicConfig: () => mocks.config() }))
vi.mock('@cbrl/supabase/server', () => ({
  createSupabaseServerClient: () => mocks.createServerClient(),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }))

function user(id: string): SessionUser {
  return {
    id,
    email: `${id}@example.com`,
    name: null,
    avatarUrl: null,
    emailVerified: true,
    appMetadata: {},
  }
}

async function load() {
  vi.resetModules()
  return import('./db')
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.config.mockReturnValue({ url: 'http://127.0.0.1:54421', key: 'publishable' })
  mocks.createServerClient.mockResolvedValue(mocks.sessionClient)
  mocks.anonClient.rpc.mockResolvedValue({ data: true, error: null })
})

describe('viewerDb', () => {
  it('returns the session client for the session user', async () => {
    mocks.getServerUser.mockResolvedValue(user('ana'))
    const { viewerDb } = await load()
    await expect(viewerDb('ana')).resolves.toBe(mocks.sessionClient)
  })

  it('refuses a viewer that is not the session user', async () => {
    mocks.getServerUser.mockResolvedValue(user('ana'))
    const { viewerDb } = await load()
    await expect(viewerDb('bia')).rejects.toThrow('viewer is not the session user')
    expect(mocks.createServerClient).not.toHaveBeenCalled()
  })

  it('refuses without a session', async () => {
    mocks.getServerUser.mockResolvedValue(null)
    const { viewerDb } = await load()
    await expect(viewerDb('ana')).rejects.toThrow('viewer is not the session user')
  })

  it('fails when Supabase is not configured', async () => {
    mocks.getServerUser.mockResolvedValue(user('ana'))
    mocks.createServerClient.mockResolvedValue(null)
    const { viewerDb } = await load()
    await expect(viewerDb('ana')).rejects.toThrow('Supabase is not configured')
  })
})

describe('pingDatabase', () => {
  it('calls health_check anonymously, after connection(), with one shared client', async () => {
    const { pingDatabase } = await load()
    await pingDatabase()
    await pingDatabase()
    expect(mocks.connection).toHaveBeenCalledTimes(2)
    expect(mocks.anonClient.rpc).toHaveBeenCalledWith('health_check')
    expect(mocks.createClient).toHaveBeenCalledTimes(1)
    const options = mocks.createClient.mock.calls[0]?.[2]
    await expect(options?.accessToken()).resolves.toBeNull()
  })

  it('throws the Data API error', async () => {
    const error = { code: 'PGRST000', message: 'down' }
    mocks.anonClient.rpc.mockResolvedValue({ data: null, error })
    const { pingDatabase } = await load()
    await expect(pingDatabase()).rejects.toBe(error)
  })

  it('fails when Supabase is not configured', async () => {
    mocks.config.mockReturnValue(null)
    const { pingDatabase } = await load()
    await expect(pingDatabase()).rejects.toThrow('Supabase is not configured')
  })
})

describe('getProfile', () => {
  it('reads the session user profile through the session client', async () => {
    mocks.getServerUser.mockResolvedValue(user('ana'))
    mocks.getProfile.mockResolvedValue({ id: 'ana', displayName: 'Ana', avatarUrl: null })
    const { getProfile } = await load()
    await expect(getProfile('ana')).resolves.toEqual({
      id: 'ana',
      displayName: 'Ana',
      avatarUrl: null,
    })
    expect(mocks.getProfile).toHaveBeenCalledWith(mocks.sessionClient, 'ana')
  })
})
