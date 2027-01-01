import { afterEach, describe, expect, it, vi } from 'vitest'
import { recordSignupOriginAction } from './signup-origin'

const mocks = vi.hoisted(() => ({
  getServerUser: vi.fn(),
  record: vi.fn(),
  forget: vi.fn(() => Promise.resolve()),
  warn: vi.fn(),
}))
vi.mock('@/lib/auth/server', () => ({ getServerUser: mocks.getServerUser }))
vi.mock('@/lib/db', () => ({ viewerDb: (id: string) => Promise.resolve(`db of ${id}`) }))
vi.mock('@cbrl/log', () => ({ logger: { warn: mocks.warn } }))
vi.mock('../new-account', () => ({ forgetNewAccount: mocks.forget }))
vi.mock('../signup-origin.write', () => ({ recordSignupOrigin: mocks.record }))

const linkedin = { channel: 'social', source: 'linkedin', medium: 'profile', campaign: null }
const direct = { channel: 'direct', source: 'direct', medium: null, campaign: null }

afterEach(() => vi.clearAllMocks())

describe('recordSignupOriginAction', () => {
  it('records the origin once and forgets the mark', async () => {
    mocks.getServerUser.mockResolvedValue({ id: 'ana' })
    mocks.record.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    expect(await recordSignupOriginAction(linkedin)).toEqual(linkedin)
    expect(mocks.record).toHaveBeenCalledWith('db of ana', linkedin)
    expect(await recordSignupOriginAction(linkedin)).toBeNull()
    expect(mocks.forget).toHaveBeenCalledTimes(2)
  })

  it('takes anything it does not recognise as a direct visit', async () => {
    mocks.getServerUser.mockResolvedValue({ id: 'ana' })
    mocks.record.mockResolvedValue(true)
    expect(await recordSignupOriginAction({ channel: 'nonsense' })).toEqual(direct)
  })

  it('does nothing without a session and only logs a failure', async () => {
    mocks.getServerUser.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'ana' })
    expect(await recordSignupOriginAction(linkedin)).toBeNull()
    expect(mocks.record).not.toHaveBeenCalled()
    mocks.record.mockRejectedValueOnce(new Error('offline'))
    expect(await recordSignupOriginAction(linkedin)).toBeNull()
    expect(mocks.warn).toHaveBeenCalledOnce()
  })
})
