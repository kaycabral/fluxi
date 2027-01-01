import type { Arrival } from '@/features/spaces/adapters/actions/connect-bank'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useConnectBank } from './use-connect-bank'

type Started = { ok: true; token: string } | { ok: false; error: string }
const start = vi.fn<() => Promise<Started>>()
const remember = vi.fn<(id: unknown) => Promise<unknown>>()
const find = vi.fn<(id: unknown) => Promise<Arrival | null>>()
vi.mock('@/features/spaces/adapters/actions/connect-bank', () => ({
  startConnectionAction: () => start(),
  rememberConnectionAction: (id: unknown) => remember(id),
  findConnectionAction: (id: unknown) => find(id),
}))
type Options = {
  connectToken: string
  connectorIds: number[]
  theme: string
  onSuccess: (data: { item: { id: string } }) => void
  onClose: () => void
}
const opened = vi.fn<(options: Options) => void>()
const init = vi.fn<() => Promise<void>>()
vi.mock('pluggy-connect-sdk', () => ({
  PluggyConnect: class {
    constructor(options: Options) {
      opened(options)
    }
    init = () => init()
  },
}))
const toast = vi.hoisted(() => ({
  loading: vi.fn(() => 'toast'),
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}))
vi.mock('sonner', () => ({ toast }))

const on = { onOpen: vi.fn(), onClose: vi.fn(), onArrived: vi.fn() }

async function connect(): Promise<Options | undefined> {
  const { result } = renderHook(() => useConnectBank(on))
  await act(() => result.current.connect())
  expect(result.current.starting).toBe(false)
  return opened.mock.calls[0]?.[0]
}

beforeEach(() => {
  start.mockResolvedValue({ ok: true, token: 'token' })
  init.mockResolvedValue()
  remember.mockResolvedValue({ ok: true })
})
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  document.documentElement.classList.remove('dark')
})

describe('useConnectBank', () => {
  it('opens Meu Pluggy with the settings out of the way, and follows the bank until it is in', async () => {
    vi.useFakeTimers()
    document.documentElement.classList.add('dark')
    const options = await connect()
    expect(options).toMatchObject({ connectToken: 'token', connectorIds: [200], theme: 'dark' })
    expect(on.onOpen).toHaveBeenCalled()

    find.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null)
    find.mockResolvedValueOnce({ bank: 'Banco Azul', otherSpace: 'Loja' })
    options?.onSuccess({ item: { id: 'item' } })
    options?.onClose()
    expect(on.onClose).toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(remember).toHaveBeenCalledWith('item')
    expect(toast.success).toHaveBeenCalledWith('Banco Azul já está no Fluxi no espaço Loja.', {
      id: 'toast',
    })
    expect(on.onArrived).toHaveBeenCalled()
  })

  it('says so when it lands in the space in view, or takes too long', async () => {
    vi.useFakeTimers()
    const options = await connect()
    remember.mockRejectedValueOnce(new Error('offline'))
    find.mockResolvedValueOnce({ bank: 'Banco Azul', otherSpace: null })
    options?.onSuccess({ item: { id: 'item' } })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(toast.success).toHaveBeenCalledWith('Banco Azul já está no Fluxi.', { id: 'toast' })

    find.mockResolvedValue(null)
    options?.onSuccess({ item: { id: 'item' } })
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('próxima sincronização'), {
      id: 'toast',
    })
  })

  it('stays in the settings when it may not connect', async () => {
    start.mockResolvedValue({ ok: false, error: 'não' })
    await connect()
    expect(toast.error).toHaveBeenCalledWith('não')
    expect(on.onOpen).not.toHaveBeenCalled()
  })

  it('comes back when the window does not open', async () => {
    init.mockRejectedValue(new Error('blocked'))
    await connect()
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('janela da Pluggy'))
    expect(on.onClose).toHaveBeenCalled()
  })
})
