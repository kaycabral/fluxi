import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  refreshed: [] as { name: string; value: string }[],
  refreshFails: false,
  warn: vi.fn(),
}))

vi.mock('@cbrl/log', () => ({ logger: { warn: mocks.warn } }))

vi.mock('@cbrl/supabase/proxy', () => ({
  updateSession: (request: NextRequest, options: { onError: (error: unknown) => void }) => {
    if (mocks.refreshFails) options.onError(new Error('supabase down'))
    const response = NextResponse.next()
    for (const { name, value } of mocks.refreshed) {
      request.cookies.set(name, value)
      response.cookies.set(name, value)
    }
    return Promise.resolve(response)
  },
}))

import { proxy } from './proxy'

const ORIGIN = 'https://fluxi.test'
const SESSION = 'sb-fluxi-auth-token'

function visit(path: string, cookie: string | null = `${SESSION}=session`): NextRequest {
  return new NextRequest(new URL(path, ORIGIN), cookie ? { headers: { cookie } } : {})
}

beforeEach(() => {
  mocks.refreshed = []
  mocks.refreshFails = false
  mocks.warn.mockReset()
})

describe('proxy — signed-in landing visit', () => {
  it('sends a signed-in visit to / straight to the painel', async () => {
    const res = await proxy(visit('/'))
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/painel`)
  })

  it('keeps the refreshed session cookie on the redirect', async () => {
    mocks.refreshed = [{ name: SESSION, value: 'refreshed' }]
    const res = await proxy(visit('/'))
    expect(res.headers.get('set-cookie')).toContain(`${SESSION}=refreshed`)
  })

  it('shows the landing when the refresh cleared the session', async () => {
    mocks.refreshed = [{ name: SESSION, value: '' }]
    const res = await proxy(visit('/'))
    expect(res.headers.get('location')).toBeNull()
  })

  it('shows the landing to a visitor without a session cookie', async () => {
    const res = await proxy(visit('/', null))
    expect(res.headers.get('location')).toBeNull()
  })

  it('shows the landing to a signed-in user who asks for it with ?home', async () => {
    const res = await proxy(visit('/?home'))
    expect(res.headers.get('location')).toBeNull()
  })

  it('leaves other pages alone', async () => {
    const res = await proxy(visit('/privacidade'))
    expect(res.headers.get('location')).toBeNull()
  })
})

describe('proxy — signed-in login visit', () => {
  it('sends a signed-in visit to the login on to next', async () => {
    const res = await proxy(visit('/login?next=%2Fcalendario'))
    expect(res.headers.get('location')).toBe(`${ORIGIN}/calendario`)
  })

  it('falls back to the painel when next is missing or off-site', async () => {
    const res = await proxy(visit('/login?next=https%3A%2F%2Fevil.test'))
    expect(res.headers.get('location')).toBe(`${ORIGIN}/painel`)
  })

  it('shows the login to a visitor without a session', async () => {
    const res = await proxy(visit('/login?next=%2Fcalendario', null))
    expect(res.headers.get('location')).toBeNull()
  })
})

describe('proxy — session refresh failure', () => {
  it('logs it and still lets the request through', async () => {
    mocks.refreshFails = true
    const res = await proxy(visit('/privacidade'))
    expect(mocks.warn).toHaveBeenCalledWith('session refresh failed', expect.anything())
    expect(res.headers.get('location')).toBeNull()
  })
})
