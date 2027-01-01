import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { claudeConnectorLink } from '../core/access'
import { AgentsSettings } from './agents-settings'

const disconnectAgentAction =
  vi.fn<(input: unknown) => Promise<{ ok: true } | { ok: false; error: string }>>()
vi.mock('@/features/agents/adapters/actions/agents', () => ({
  disconnectAgentAction: (input: unknown) => disconnectAgentAction(input),
}))
beforeEach(() => vi.clearAllMocks())

const claudeLink = claudeConnectorLink('https://ref.supabase.co')
const AGENT = {
  clientId: 'c1',
  name: 'Fluxi',
  access: 'read',
  expiresAt: '2027-04-01T15:00:00Z',
  lastUsedAt: null,
} as const
const onChanged = vi.fn<() => void>()

it('opens Claude with Fluxi filled in, and lists nothing before', () => {
  render(<AgentsSettings data={{ claudeLink, agents: [] }} onChanged={onChanged} />)
  const href = screen.getByRole('link', { name: 'Conectar' }).getAttribute('href') ?? ''
  const { origin, searchParams } = new URL(href)
  expect(origin).toBe('https://claude.ai')
  expect(searchParams.get('connectorUrl')).toBe('https://ref.supabase.co/functions/v1/mcp')
  expect(screen.queryByRole('list', { name: 'Autorizações' })).not.toBeInTheDocument()
})

it('says what each one may do and until when', () => {
  const used = { ...AGENT, clientId: 'c2', lastUsedAt: '2027-01-02T15:00:00Z' }
  render(<AgentsSettings data={{ claudeLink, agents: [AGENT, used] }} onChanged={onChanged} />)
  expect(
    screen.getByText('Só consultar · Ainda não usado · Vence em 01/04/2027'),
  ).toBeInTheDocument()
  expect(screen.getByText(/Usado em 02\/01\/2027/)).toBeInTheDocument()
})

it('disconnects, or says why not', async () => {
  disconnectAgentAction.mockResolvedValueOnce({ ok: false, error: 'Sessão expirada.' })
  disconnectAgentAction.mockRejectedValueOnce(new Error('down'))
  disconnectAgentAction.mockResolvedValueOnce({ ok: true })
  render(<AgentsSettings data={{ claudeLink, agents: [AGENT] }} onChanged={onChanged} />)
  const button = screen.getByRole('button', { name: 'Desconectar Fluxi' })
  await userEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Sessão expirada.')
  await userEvent.click(button)
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível'))
  expect(onChanged).not.toHaveBeenCalled()
  await userEvent.click(button)
  await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
  expect(disconnectAgentAction).toHaveBeenCalledWith({ clientId: 'c1' })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
