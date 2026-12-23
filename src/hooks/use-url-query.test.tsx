import { act, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setUrlQuery, useUrlQuery } from './use-url-query'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('modo=ano'),
}))

function Search() {
  return <p>{useUrlQuery('/calendario')}</p>
}

beforeEach(() => history.replaceState(null, '', '/calendario?modo=mes'))

describe('useUrlQuery', () => {
  it('follows the browser, ahead of the router', () => {
    render(<Search />)
    expect(screen.getByText('modo=mes')).toBeInTheDocument()
    const entries = history.length
    act(() => setUrlQuery('/calendario?modo=dia', 'replace'))
    expect(screen.getByText('modo=dia')).toBeInTheDocument()
    expect(history.length).toBe(entries)
    act(() => setUrlQuery('/calendario?modo=semana', 'push'))
    expect(screen.getByText('modo=semana')).toBeInTheDocument()
    expect(history.length).toBe(entries + 1)
  })

  it("uses the router's query on the server and while the browser is on another page", () => {
    expect(renderToString(<Search />)).toBe('<p>modo=ano</p>')
    history.replaceState(null, '', '/painel?modo=mes')
    render(<Search />)
    expect(screen.getByText('modo=ano')).toBeInTheDocument()
  })
})
