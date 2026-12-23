import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RefreshBalanceButton } from './refresh-balance-button'

const refresh = vi.hoisted(() => vi.fn())
const start = vi.hoisted(() => vi.fn())
const result = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  info: vi.fn<(title: string, options: { description: ReactNode }) => void>(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/features/bank-feed/adapters/actions/refresh', () => ({
  startBankRefreshAction: start,
  bankRefreshResultAction: result,
}))
vi.mock('sonner', () => ({ toast }))

beforeEach(() => {
  vi.useFakeTimers()
  start.mockResolvedValue({ ok: true, runId: 'run-1' })
})
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

async function click() {
  fireEvent.click(screen.getByRole('button'))
  await act(() => vi.advanceTimersByTimeAsync(0))
}
const poll = () => act(() => vi.advanceTimersByTimeAsync(2_000))

describe('RefreshBalanceButton', () => {
  it('spins until the run ends, then counts the new entries', async () => {
    result.mockResolvedValueOnce({ state: 'running' })
    result.mockResolvedValueOnce({ state: 'done', created: 3, banks: [] })
    render(<RefreshBalanceButton />)
    await click()
    await poll()
    expect(screen.getByRole('button', { name: 'Buscando novidades dos bancos' })).toBeDisabled()
    await poll()
    expect(result).toHaveBeenLastCalledWith('run-1')
    expect(toast.success).toHaveBeenCalledWith('3 lançamentos novos')
    expect(refresh).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Buscar novidades dos bancos' })).toBeEnabled()
  })

  it('says one entry in the singular', async () => {
    result.mockResolvedValue({ state: 'done', created: 1, banks: [] })
    render(<RefreshBalanceButton />)
    await click()
    await poll()
    expect(toast.success).toHaveBeenCalledWith('1 lançamento novo')
  })

  it('says when each bank updates when nothing is new', async () => {
    result.mockResolvedValue({
      state: 'done',
      created: 0,
      banks: ['Itaú: Atualizada hoje às 16:09'],
    })
    render(<RefreshBalanceButton />)
    await click()
    await poll()
    expect(toast.info).toHaveBeenCalledWith('Nada novo nos bancos', {
      description: expect.anything() as unknown,
    })
    const [, options] = toast.info.mock.calls[0] ?? []
    render(options?.description)
    expect(screen.getByRole('listitem')).toHaveTextContent('Itaú: Atualizada hoje às 16:09')
  })

  it('says a refusal at once, without following anything', async () => {
    start.mockResolvedValue({ ok: false, error: 'Nenhum banco conectado.' })
    render(<RefreshBalanceButton />)
    await click()
    expect(toast.error).toHaveBeenCalledWith('Nenhum banco conectado.')
    expect(result).not.toHaveBeenCalled()
    expect(screen.getByRole('button')).toBeEnabled()
  })

  it('says a failed run and a lost connection', async () => {
    result.mockResolvedValueOnce({ state: 'failed', error: 'Falhou.' })
    render(<RefreshBalanceButton />)
    await click()
    await poll()
    expect(toast.error).toHaveBeenCalledWith('Falhou.')
    start.mockRejectedValue(new Error('offline'))
    await click()
    expect(toast.error).toHaveBeenLastCalledWith(expect.stringMatching(/^Não deu para buscar/))
    expect(screen.getByRole('button')).toBeEnabled()
  })

  it('stops following once the page is left', async () => {
    const { unmount } = render(<RefreshBalanceButton />)
    await click()
    unmount()
    await poll()
    expect(result).not.toHaveBeenCalled()
  })
})
