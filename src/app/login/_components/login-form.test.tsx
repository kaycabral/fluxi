import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LoginForm } from './login-form'

const signIn = vi.fn<() => Promise<void>>()
const hookNext = vi.fn<(next: string) => void>()
let pending = false
vi.mock('@/hooks/use-google-sign-in', () => ({
  useGoogleSignIn: (next: string) => {
    hookNext(next)
    return { signIn, pending }
  },
}))

const toastError = vi.fn<(message: string) => void>()
vi.mock('sonner', () => ({ toast: { error: (message: string) => toastError(message) } }))

describe('LoginForm', () => {
  afterEach(() => {
    vi.resetAllMocks()
    pending = false
  })

  it('greets, offers Google only and links the legal pages', () => {
    render(<LoginForm next="/painel" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Entre na sua conta' })).toBeVisible()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Termos de Uso' })).toHaveAttribute('href', '/termos')
    expect(screen.getByRole('link', { name: 'Política de Privacidade' })).toHaveAttribute(
      'href',
      '/privacidade',
    )
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('starts the Google sign-in back to the requested page', async () => {
    render(<LoginForm next="/calendario" />)
    await userEvent.click(screen.getByRole('button', { name: 'Continuar com Google' }))
    expect(hookNext).toHaveBeenLastCalledWith('/calendario')
    expect(signIn).toHaveBeenCalledOnce()
  })

  it('locks the button while Google is on its way', () => {
    pending = true
    render(<LoginForm next="/painel" />)
    expect(screen.getByRole('button', { name: 'Conectando…' })).toBeDisabled()
  })

  it('tells the user when the last attempt failed', () => {
    render(<LoginForm next="/painel" failed />)
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('login'))
  })
})
