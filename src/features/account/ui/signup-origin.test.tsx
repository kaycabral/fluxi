import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SignupOrigin } from './signup-origin'

const mocks = vi.hoisted(() => ({ record: vi.fn(), track: vi.fn() }))
vi.mock('@/features/account/adapters/actions/signup-origin', () => ({
  recordSignupOriginAction: mocks.record,
}))
vi.mock('@vercel/analytics', () => ({ track: mocks.track }))

const linkedin = { channel: 'social', source: 'linkedin', medium: 'profile', campaign: null }

describe('SignupOrigin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.sessionStorage.clear()
    window.history.replaceState(null, '', '/painel?utm_source=linkedin&utm_medium=profile')
  })

  it('records where the person came from and counts the sign-up', async () => {
    mocks.record.mockResolvedValue(linkedin)
    render(<SignupOrigin />)
    await waitFor(() => expect(mocks.track).toHaveBeenCalledWith('signup', linkedin))
    expect(mocks.record).toHaveBeenCalledWith(linkedin)
  })

  it('counts nothing when nothing was recorded, or it failed', async () => {
    mocks.record.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
    render(<SignupOrigin />)
    render(<SignupOrigin />)
    await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(2))
    expect(mocks.track).not.toHaveBeenCalled()
  })
})
