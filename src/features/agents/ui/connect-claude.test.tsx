import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { claudeConnectorLink } from '../core/access'
import { ConnectClaude, useClaudeLink } from './connect-claude'

const claudeLinkAction = vi.fn<() => Promise<string | null>>()
vi.mock('@/features/agents/adapters/actions/agents', () => ({
  claudeLinkAction: () => claudeLinkAction(),
}))
beforeEach(() => vi.clearAllMocks())

it('opens Claude with Fluxi filled in', () => {
  render(<ConnectClaude link={claudeConnectorLink('https://ref.supabase.co')} />)
  const href = screen.getByRole('link', { name: 'Conectar' }).getAttribute('href') ?? ''
  const { origin, searchParams } = new URL(href)
  expect(origin).toBe('https://claude.ai')
  expect(searchParams.get('connectorUrl')).toBe('https://ref.supabase.co/functions/v1/mcp')
})

it('asks only once wanted', async () => {
  claudeLinkAction.mockResolvedValue('https://claude.ai/x')
  const { result, rerender } = renderHook(({ wanted }) => useClaudeLink(wanted), {
    initialProps: { wanted: false },
  })
  expect(claudeLinkAction).not.toHaveBeenCalled()
  rerender({ wanted: true })
  await waitFor(() => expect(result.current).toBe('https://claude.ai/x'))
})

it('has nothing when it cannot be told who asks', async () => {
  claudeLinkAction.mockRejectedValue(new Error('down'))
  const { result } = renderHook(() => useClaudeLink(true))
  await waitFor(() => expect(claudeLinkAction).toHaveBeenCalled())
  expect(result.current).toBeNull()
})
