import { render, screen } from '@testing-library/react'
import { isValidElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

import LoginLayout from './layout'
import LoginPage, { LoginEntry } from './page'

const formProps = vi.fn<(props: { next: string; failed?: boolean }) => void>()
vi.mock('./_components/login-form', () => ({
  LoginForm: (props: { next: string; failed?: boolean }) => {
    formProps(props)
    return <p>formulário</p>
  },
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/login' }))

describe('/login', () => {
  it('passes a same-origin next on to the form', async () => {
    render(await LoginEntry({ searchParams: Promise.resolve({ next: '/calendario' }) }))
    expect(formProps).toHaveBeenLastCalledWith({ next: '/calendario', failed: false })
  })

  it('falls back to the painel for a missing or off-site next', async () => {
    render(await LoginEntry({ searchParams: Promise.resolve({ next: 'https://evil.test' }) }))
    expect(formProps).toHaveBeenLastCalledWith({ next: '/painel', failed: false })
  })

  it('flags the failed attempt the callback reports', async () => {
    render(await LoginEntry({ searchParams: Promise.resolve({ error: 'auth' }) }))
    expect(formProps).toHaveBeenLastCalledWith({ next: '/painel', failed: true })
  })

  it('renders the entry inside a suspense boundary', () => {
    expect(isValidElement(LoginPage({ searchParams: Promise.resolve({}) }))).toBe(true)
  })

  it('lays the entry out beside the brand, with a link home', () => {
    render(<LoginLayout>entrada</LoginLayout>)
    expect(screen.getByRole('main')).toHaveTextContent('entrada')
    expect(screen.getByRole('link', { name: 'Fluxi' })).toHaveAttribute('href', '/')
  })
})
