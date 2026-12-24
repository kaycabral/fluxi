import { makeEntry } from '@/features/ledger/core/fixtures'
import { addMonths } from '@/features/ledger/core/month'
import type { LedgerData } from '@/features/ledger/core/view'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { blockOf, IDS, sampleData, windowOf } from './test-fixtures'
import { useLedgerHistory, useMonthsHistory } from './use-ledger-history'

const refresh = vi.fn<() => void>()
const router = { refresh }
vi.mock('next/navigation', () => ({ useRouter: () => router }))

/** One R$ 10,00 purchase a month since Jan/2024. */
function years(cents = -1000): LedgerData {
  const data = sampleData()
  return {
    ...data,
    entries: [
      ...Array.from({ length: 35 }, (_, i) =>
        makeEntry({
          id: `m${i}`,
          recurrence: 'none',
          accountId: IDS.cc,
          startMonth: addMonths('2024-01', i),
          amountCents: cents,
        }),
      ),
      ...data.entries,
    ],
  }
}

let server = years()
const fetchMock = vi.fn<(url: string, init?: { signal?: AbortSignal }) => Promise<Response>>()
const answer = (url: string) => {
  const params = new URL(url, 'http://x').searchParams
  return Response.json(blockOf(server, params.get('from') ?? '', params.get('before') ?? ''))
}
const asked = () => fetchMock.mock.calls.map(([url]) => url)

beforeEach(() => {
  vi.clearAllMocks()
  server = years()
  fetchMock.mockImplementation((url) => Promise.resolve(answer(url)))
  vi.stubGlobal('fetch', fetchMock)
})

describe('useLedgerHistory', () => {
  it('reads older blocks up to the target, and more when it moves back', async () => {
    const opened = windowOf(server, '2026-11')
    const { result, rerender } = renderHook(({ target }) => useLedgerHistory(opened, target), {
      initialProps: { target: '2026-01' },
    })
    await waitFor(() => expect(result.current.data.history?.since).toBe('2026-01'))
    expect(asked()).toEqual(['/api/ledger/older?from=2026-01&before=2026-11'])
    rerender({ target: '1900-01' })
    await waitFor(() => expect(result.current.data.history?.since).toBe('2024-01'))
    expect(asked()).toHaveLength(3)
    expect(result.current.data.entries).toHaveLength(server.entries.length)
  })

  it('asks for nothing when the whole ledger is there', () => {
    renderHook(() => useLedgerHistory(server, '1900-01'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps the old months on screen until a saved ledger reaches as far back', async () => {
    const { result, rerender } = renderHook(({ data }) => useLedgerHistory(data, '2026-05'), {
      initialProps: { data: windowOf(server, '2026-11') },
    })
    await waitFor(() => expect(result.current.data.history?.since).toBe('2026-05'))
    let release = () => {}
    fetchMock.mockImplementation(
      (url) => new Promise((resolve) => (release = () => resolve(answer(url)))),
    )
    server = years(-5000)
    rerender({ data: windowOf(server, '2026-11') })
    expect(result.current.data.history?.since).toBe('2026-05')
    act(() => release())
    await waitFor(() =>
      expect(result.current.data.entries.find((e) => e.id === 'm30')?.amountCents).toBe(-5000),
    )
    expect(result.current.data.history?.since).toBe('2026-05')
  })

  it('reads the ledger again when a block does not fit, but not forever', async () => {
    const stale = () => windowOf(years(-9999), '2026-11') as LedgerData
    const { result, rerender } = renderHook(({ data }) => useLedgerHistory(data, '2026-05'), {
      initialProps: { data: stale() },
    })
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    rerender({ data: stale() })
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2))
    expect(result.current.failed).toBe(false)
    rerender({ data: stale() })
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('says it failed, and tries again when asked or when walking further back', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }))
    const opened = windowOf(server, '2026-11')
    const { result, rerender } = renderHook(({ target }) => useLedgerHistory(opened, target), {
      initialProps: { target: '2026-08' },
    })
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    act(() => result.current.retry())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.failed).toBe(true))
    fetchMock.mockImplementation((url) => Promise.resolve(answer(url)))
    rerender({ target: '2026-07' })
    await waitFor(() => expect(result.current.data.history?.since).toBe('2026-07'))
    expect(result.current.failed).toBe(false)
  })
})

describe('useLedgerHistory answers', () => {
  it('takes an unexpected answer (a login page) as a failure', async () => {
    fetchMock.mockResolvedValue(Response.json({ error: 'nope' }))
    const opened = windowOf(server, '2026-11')
    const { result } = renderHook(() => useLedgerHistory(opened, '2026-08'))
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.data).toBe(opened)
  })

  it('ignores what arrives after leaving the screen', async () => {
    for (const late of [
      (url: string) => Promise.resolve(answer(url)),
      () => Promise.reject(new Error('aborted')),
    ]) {
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      fetchMock.mockImplementation((url) => gate.then(() => late(url)))
      const opened = windowOf(server, '2026-11')
      const { result, unmount } = renderHook(() => useLedgerHistory(opened, '2026-08'))
      unmount()
      await act(async () => {
        release()
        await new Promise((resolve) => setTimeout(resolve, 5))
      })
      expect(result.current.data).toBe(opened)
      expect(result.current.failed).toBe(false)
    }
  })
})

describe('useMonthsHistory', () => {
  it('stays a few months behind the oldest month shown', async () => {
    const opened = windowOf(server, '2026-12')
    const { result } = renderHook(() => useMonthsHistory(opened, '2026-12'))
    await waitFor(() => expect(result.current.data.history?.since).toBe('2026-09'))
    act(() => result.current.showMonth('2026-08'))
    act(() => result.current.showMonth('2026-12'))
    await waitFor(() => expect(result.current.data.history?.since).toBe('2026-05'))
  })
})
