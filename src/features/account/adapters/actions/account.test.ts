import type { SessionUser } from '@cbrl/supabase'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deleteAccountAction } from './account'

const getServerUser = vi.fn<() => Promise<SessionUser | null>>()
const deleteAccount = vi.fn<(userId: string) => Promise<boolean>>()
const signOut = vi.fn<(opts: unknown) => Promise<unknown>>()

vi.mock('@/lib/auth/server', () => ({ getServerUser: () => getServerUser() }))
vi.mock('../account.write', () => ({ deleteAccount: (id: string) => deleteAccount(id) }))
vi.mock('@cbrl/supabase/server', () => ({
  createSupabaseServerClient: () =>
    Promise.resolve({ auth: { signOut: (o: unknown) => signOut(o) } }),
}))

const user: SessionUser = {
  id: 'session-user',
  email: 'ana@example.com',
  name: 'Ana',
  avatarUrl: null,
  emailVerified: true,
  appMetadata: {},
}

beforeEach(() => {
  getServerUser.mockResolvedValue(user)
  deleteAccount.mockResolvedValue(true)
  signOut.mockResolvedValue({ error: null })
})
afterEach(() => vi.clearAllMocks())

describe('deleteAccountAction', () => {
  it('deletes only the session user and ends the session', async () => {
    expect(await deleteAccountAction()).toEqual({ ok: true })
    expect(deleteAccount).toHaveBeenCalledWith('session-user')
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('refuses without a session', async () => {
    getServerUser.mockResolvedValue(null)
    expect(await deleteAccountAction()).toMatchObject({ ok: false })
    expect(deleteAccount).not.toHaveBeenCalled()
  })

  it('keeps the session when nothing was deleted or the database fails', async () => {
    deleteAccount.mockResolvedValueOnce(false)
    expect(await deleteAccountAction()).toMatchObject({ ok: false })
    deleteAccount.mockRejectedValueOnce(new Error('boom'))
    expect(await deleteAccountAction()).toMatchObject({ ok: false })
    expect(signOut).not.toHaveBeenCalled()
  })

  it('still succeeds when clearing the cookies fails', async () => {
    signOut.mockRejectedValue(new Error('network'))
    expect(await deleteAccountAction()).toEqual({ ok: true })
  })
})
