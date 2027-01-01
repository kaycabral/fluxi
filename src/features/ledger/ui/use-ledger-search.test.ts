import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLedgerSearch } from './use-ledger-search'

const answer = (id: string) => Response.json({ entries: [{ id }], connectedAccountIds: [] })
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const search = (request: string, version: unknown = 1) =>
  renderHook((p: { request: string; version: unknown }) => useLedgerSearch(p.request, p.version), {
    initialProps: { request, version },
  })

/** A pending answer for each call, released by hand, whatever the abort says. */
function held() {
  const calls: { resolve: (r: Response) => void; reject: (e: Error) => void }[] = []
  fetchMock.mockImplementation(
    () => new Promise<Response>((resolve, reject) => calls.push({ resolve, reject })),
  )
  return calls
}

describe('useLedgerSearch', () => {
  it('asks nothing without a search', () => {
    const { result } = search('')
    expect(result.current).toMatchObject({ found: null, failed: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('ignores late answers and failures of an earlier request', async () => {
    const calls = held()
    const { result, rerender } = search('q=a')
    await waitFor(() => expect(calls).toHaveLength(1))
    rerender({ request: 'q=ab', version: 1 })
    await waitFor(() => expect(calls).toHaveLength(2))
    rerender({ request: 'q=abc', version: 1 })
    await waitFor(() => expect(calls).toHaveLength(3))
    await act(async () => {
      calls[2]?.resolve(answer('abc'))
      await Promise.resolve()
    })
    await waitFor(() => expect(result.current.found?.entries[0]?.id).toBe('abc'))
    await act(async () => {
      calls[0]?.resolve(answer('a'))
      calls[1]?.reject(new Error('aborted'))
      await Promise.resolve()
    })
    expect(result.current.found?.entries[0]?.id).toBe('abc')
    expect(result.current.failed).toBe(false)
  })

  it('keeps the answer while a changed ledger is read again', async () => {
    const calls = held()
    const { result, rerender } = search('q=a')
    await waitFor(() => expect(calls).toHaveLength(1))
    calls[0]?.resolve(answer('before'))
    await waitFor(() => expect(result.current.found?.entries[0]?.id).toBe('before'))
    rerender({ request: 'q=a', version: 2 })
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(result.current.found?.entries[0]?.id).toBe('before')
    calls[1]?.resolve(answer('after'))
    await waitFor(() => expect(result.current.found?.entries[0]?.id).toBe('after'))
  })

  it('takes an unexpected answer as a failure, and tries again', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ login: true }))
    fetchMock.mockResolvedValueOnce(answer('a'))
    const { result } = search('q=a')
    await waitFor(() => expect(result.current.failed).toBe(true))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.found?.entries[0]?.id).toBe('a'))
    expect(result.current.failed).toBe(false)
  })
})
