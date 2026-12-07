import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import LandingPage from './page'

describe('landing page', () => {
  it('explains Fluxi and leads a signed-out visitor to the login', () => {
    render(<LandingPage />)

    expect(screen.getByRole('heading', { level: 1, name: 'Fluxi' })).toBeInTheDocument()
    expect(screen.getByText(/transações recorrentes/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: 'Começar agora' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('banner')).toHaveAttribute('data-slot', 'site-header')
    expect(screen.getByRole('link', { name: 'Privacidade' })).toHaveAttribute(
      'href',
      '/privacidade',
    )
    expect(screen.getByRole('link', { name: 'Termos' })).toHaveAttribute('href', '/termos')
  })
})
