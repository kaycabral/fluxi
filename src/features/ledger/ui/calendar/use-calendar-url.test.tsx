import { act, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openCalendarUrl, useCalendarSearch } from './use-calendar-url'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('modo=ano'),
}))

function Search() {
  return <p>{useCalendarSearch()}</p>
}

beforeEach(() => history.replaceState(null, '', '/calendario?modo=mes'))

describe('useCalendarSearch', () => {
  it('follows the browser, ahead of the router', () => {
    render(<Search />)
    expect(screen.getByText('modo=mes')).toBeInTheDocument()
    act(() => openCalendarUrl('/calendario?modo=dia'))
    expect(screen.getByText('modo=dia')).toBeInTheDocument()
  })

  it("uses the router's query on the server and while the browser is on another page", () => {
    expect(renderToString(<Search />)).toBe('<p>modo=ano</p>')
    history.replaceState(null, '', '/painel?modo=mes')
    render(<Search />)
    expect(screen.getByText('modo=ano')).toBeInTheDocument()
  })
})
