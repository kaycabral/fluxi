import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RefreshBalanceButton } from './refresh-balance-button'

const refresh = vi.hoisted(() => vi.fn())
const action = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/features/bank-feed/adapters/actions/refresh', () => ({
  refreshBankBalancesAction: action,
}))
vi.mock('sonner', () => ({ toast: { error: toastError } }))

const OLD = '2020-01-01T09:00:00.000Z'

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

async function click() {
  fireEvent.click(screen.getByRole('button'))
  await act(() => Promise.resolve())
}

describe('RefreshBalanceButton', () => {
  it('polls while the sync runs and stops once the banks were read again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    action.mockResolvedValue({ ok: true, availableAt: null })
    const { rerender } = render(<RefreshBalanceButton availableAt={null} checkedAt={OLD} />)
    await click()
    expect(screen.getByRole('button', { name: 'Atualizando saldo de hoje' })).toBeDisabled()
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(refresh).toHaveBeenCalled()
    rerender(
      <RefreshBalanceButton availableAt={null} checkedAt={new Date(Date.now()).toISOString()} />,
    )
    expect(screen.getByRole('button', { name: 'Atualizar saldo de hoje' })).toBeEnabled()
  })

  it('gives up spinning after a while', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    action.mockResolvedValue({ ok: true, availableAt: null })
    render(<RefreshBalanceButton availableAt={null} checkedAt={OLD} />)
    await click()
    await act(() => vi.advanceTimersByTimeAsync(180_000))
    expect(screen.getByRole('button', { name: 'Atualizar saldo de hoje' })).toBeEnabled()
  })

  it('says a refusal and stays off until the next allowed time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const later = new Date(Date.now() + 60_000).toISOString()
    action.mockResolvedValue({
      ok: false,
      error: 'Não foi possível atualizar agora.',
      availableAt: later,
    })
    render(<RefreshBalanceButton availableAt={null} checkedAt={OLD} />)
    await click()
    expect(toastError).toHaveBeenCalledWith('Não foi possível atualizar agora.')
    expect(screen.getByRole('button')).toBeDisabled()
    await act(() => vi.advanceTimersByTimeAsync(61_000))
    expect(screen.getByRole('button')).toBeEnabled()
  })
})
