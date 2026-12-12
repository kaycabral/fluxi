import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getServerUser: vi.fn() }))

vi.mock('@/lib/auth/server', () => ({ getServerUser: mocks.getServerUser }))
vi.mock('next/server', () => ({ connection: vi.fn(async () => {}) }))
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`__REDIRECT__:${path}`)
  },
}))

const { default: StartPage, StartRedirect, metadata } = await import('./page')

async function destination(): Promise<string> {
  try {
    await StartRedirect()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.startsWith('__REDIRECT__:')) return msg.slice('__REDIRECT__:'.length)
    throw err
  }
  throw new Error('Expected a redirect')
}

describe('/start', () => {
  beforeEach(() => mocks.getServerUser.mockReset())

  it('opens the painel for a signed-in user', async () => {
    mocks.getServerUser.mockResolvedValue({ id: 'u1' })
    expect(await destination()).toBe('/painel')
  })

  it('sends a visitor without a valid session to the login, back to the painel', async () => {
    mocks.getServerUser.mockResolvedValue(null)
    expect(await destination()).toBe('/login?next=%2Fpainel')
  })

  it('streams the redirect behind Suspense', () => {
    expect(StartPage()).toMatchObject({ props: { children: { type: StartRedirect } } })
  })

  it('is never indexed', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })
})
