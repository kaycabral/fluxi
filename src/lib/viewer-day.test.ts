import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { viewerTimeZone, viewerToday } from './viewer-day'

vi.mock('server-only', () => ({}))
let cookie: string | undefined
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({ get: () => (cookie === undefined ? undefined : { value: cookie }) }),
}))

beforeEach(() => {
  // 23:30 of the 22nd in Manaus, 00:30 of the 23rd in São Paulo.
  vi.useFakeTimers({ now: new Date('2026-12-23T03:30:00Z'), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  cookie = undefined
})

describe('viewer day', () => {
  it("is the device's day, not São Paulo's", async () => {
    cookie = 'America/Manaus'
    expect(await viewerTimeZone()).toBe('America/Manaus')
    expect(await viewerToday()).toBe('2026-12-22')
  })

  it('is São Paulo until the device says otherwise', async () => {
    expect(await viewerToday()).toBe('2026-12-23')
  })
})
