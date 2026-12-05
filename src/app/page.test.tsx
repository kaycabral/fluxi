import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LandingPage from './page'

vi.mock('./_components/sign-in-button', () => ({
  SignInButton: () => <button type="button">Continuar com Google</button>,
}))

describe('landing page', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('explains Fluxi and offers the Google sign-in to a signed-out visitor', () => {
    render(<LandingPage />)

    expect(screen.getByRole('heading', { level: 1, name: 'Fluxi' })).toBeInTheDocument()
    expect(screen.getByText(/transações recorrentes/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continuar com Google' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacidade' })).toHaveAttribute(
      'href',
      '/privacidade',
    )
    expect(screen.getByRole('link', { name: 'Termos' })).toHaveAttribute('href', '/termos')
  })
})
