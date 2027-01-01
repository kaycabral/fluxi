import type { AuthorizationRequest } from '@/features/agents/adapters/agents.repo'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import ConsentPage, { Consent } from './page'

const getServerUser = vi.fn<() => Promise<{ id: string } | null>>()
const isOwner = vi.fn<() => Promise<boolean>>()
const readAuthorization = vi.fn<() => Promise<AuthorizationRequest | null>>()
vi.mock('@/lib/auth/server', () => ({ getServerUser: () => getServerUser() }))
vi.mock('@/features/agents/adapters/agents.repo', () => ({
  isOwner: () => isOwner(),
  readAuthorization: () => readAuthorization(),
}))
vi.mock('@/features/agents/adapters/actions/agents', () => ({}))
vi.mock('@cbrl/log', () => ({ logger: { error: vi.fn() } }))
vi.mock('next/server', async (original) => ({
  ...(await original<object>()),
  connection: () => Promise.resolve(),
}))
vi.mock('next/navigation', async (original) => ({
  ...(await original<object>()),
  notFound: () => {
    throw new Error('not found')
  },
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
}))
vi.mock('@/features/agents/ui/consent-form', () => ({
  ConsentForm: ({ name }: { name: string }) => <p>consent for {name}</p>,
  AllowedBefore: ({ to }: { to: string }) => <p>again to {to}</p>,
}))

const open = (id?: string) =>
  Consent({ searchParams: Promise.resolve(id === undefined ? {} : { authorization_id: id }) })

beforeEach(() => {
  getServerUser.mockResolvedValue({ id: 'u1' })
  isOwner.mockResolvedValue(true)
  readAuthorization.mockResolvedValue(null)
})

const ASKING = {
  clientId: 'c',
  name: 'Claude',
  returnsTo: 'https://claude.ai/callback',
  email: 'ana@example.com',
}

it('opens the system only to who runs Fluxi', async () => {
  readAuthorization.mockResolvedValue({ ...ASKING, name: 'Fluxi Admin' })
  isOwner.mockResolvedValue(false)
  await expect(open('request-1')).rejects.toThrow('not found')
  isOwner.mockResolvedValue(true)
  render(await open('request-1'))
  expect(screen.getByText('consent for Fluxi Admin')).toBeVisible()
})

it('asks anyone about their own money', async () => {
  isOwner.mockResolvedValue(false)
  readAuthorization.mockResolvedValue(ASKING)
  render(await open('request-1'))
  expect(screen.getByText('consent for Claude')).toBeVisible()
})

it('still asks when it was allowed before', async () => {
  readAuthorization.mockResolvedValue({ redirectUrl: 'https://claude.ai/ok' })
  render(await open('request-1'))
  expect(screen.getByText('again to https://claude.ai/ok')).toBeVisible()
})

it('takes who is signed out through the login', async () => {
  getServerUser.mockResolvedValue(null)
  await expect(open('request-1')).rejects.toThrow(
    'redirect /login?next=%2Foauth%2Fconsent%3Fauthorization_id%3Drequest-1',
  )
})

it.each([undefined, '../x', 'request-1'])('says when there is no such request (%s)', async (id) => {
  render(await open(id))
  expect(screen.getByRole('heading', { name: 'Este pedido não vale mais' })).toBeVisible()
})

it('says so too when the backend does not answer', async () => {
  readAuthorization.mockRejectedValue(new Error('down'))
  render(await open('request-1'))
  expect(screen.getByRole('heading', { name: 'Este pedido não vale mais' })).toBeVisible()
})

it('wears the brand while it loads', () => {
  const pending = new Promise<{ authorization_id?: string }>(() => undefined)
  render(<ConsentPage searchParams={pending} />)
  expect(screen.getAllByText('Fluxi').length).toBeGreaterThan(0)
})
