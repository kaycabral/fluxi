import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AllowedBefore, ConsentForm } from './consent-form'

type Answer = { ok: true; redirectUrl: string } | { ok: false; error: string }
const answerAuthorizationAction = vi.fn<(input: unknown) => Promise<Answer>>()
vi.mock('@/features/agents/adapters/actions/agents', () => ({
  answerAuthorizationAction: (input: unknown) => answerAuthorizationAction(input),
}))

const mfa = {
  listFactors: vi.fn<() => Promise<unknown>>(),
  unenroll: vi.fn<(input: unknown) => Promise<unknown>>(),
  enroll: vi.fn<(input: unknown) => Promise<unknown>>(),
  challengeAndVerify: vi.fn<(input: unknown) => Promise<{ error: Error | null }>>(),
}
let signedIn = true
vi.mock('@cbrl/supabase/client', () => ({
  getSupabaseBrowserClient: () => (signedIn ? { auth: { mfa } } : null),
}))
const leave = vi.fn<(url: string) => void>()
const show = (name = 'Claude') =>
  render(
    <ConsentForm
      authorizationId="request-1"
      name={name}
      redirectUri="https://claude.ai/callback"
      email="ana@example.com"
      leave={leave}
    />,
  )

beforeEach(() => {
  vi.clearAllMocks()
  signedIn = true
  mfa.listFactors.mockResolvedValue({ data: { all: [{ id: 'f1' }], totp: [{ id: 'f1' }] } })
  mfa.challengeAndVerify.mockResolvedValue({ error: null })
  answerAuthorizationAction.mockResolvedValue({ ok: true, redirectUrl: 'https://claude.ai/ok' })
})

it('says who asks, where the answer goes, and starts from the least', async () => {
  show()
  expect(screen.getByRole('heading', { name: 'Conectar “Claude”?' })).toBeVisible()
  expect(screen.getByText('claude.ai')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Conectar' }))
  expect(answerAuthorizationAction).toHaveBeenCalledWith({
    authorizationId: 'request-1',
    access: 'read',
  })
  expect(leave).toHaveBeenCalledWith('https://claude.ai/ok')
})

it('lets it change things only when chosen, and back again', async () => {
  show()
  await userEvent.click(screen.getByRole('radio', { name: /^Consultar e alterar/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Conectar' }))
  expect(answerAuthorizationAction).toHaveBeenLastCalledWith(
    expect.objectContaining({ access: 'write' }),
  )
  await userEvent.click(screen.getByRole('radio', { name: /^Só consultar/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Conectar' }))
  expect(answerAuthorizationAction).toHaveBeenLastCalledWith(
    expect.objectContaining({ access: 'read' }),
  )
})

it('never offers an agent of the money to run the system', () => {
  show('Fluxi')
  expect(screen.getAllByRole('radio')).toHaveLength(2)
  expect(screen.queryByText('Administrar o sistema')).not.toBeInTheDocument()
})

describe('running the system', () => {
  const ask = async () => {
    show('Fluxi Admin')
    await userEvent.click(screen.getByRole('button', { name: 'Conectar' }))
  }
  const type = async (code: string) => {
    await userEvent.type(await screen.findByLabelText('Código do app autenticador'), code)
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  }

  it('is all its own client may be allowed', () => {
    show('Fluxi Admin')
    expect(screen.getByText('Administrar o sistema')).toBeVisible()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('takes the code of the authenticator, and nothing goes without it', async () => {
    await ask()
    expect(answerAuthorizationAction).not.toHaveBeenCalled()
    mfa.challengeAndVerify.mockResolvedValueOnce({ error: new Error('wrong') })
    await type('123 456')
    expect(await screen.findByRole('alert')).toHaveTextContent('Código incorreto')
    expect(answerAuthorizationAction).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(mfa.challengeAndVerify).toHaveBeenLastCalledWith({ factorId: 'f1', code: '123456' })
    expect(answerAuthorizationAction).toHaveBeenCalledWith({
      authorizationId: 'request-1',
      access: 'operate',
    })
    expect(leave).toHaveBeenCalled()
  })

  it('sets the authenticator up the first time, over one left halfway', async () => {
    mfa.listFactors.mockResolvedValue({ data: { all: [{ id: 'half' }], totp: [] } })
    mfa.enroll.mockResolvedValue({
      data: { id: 'f2', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg/>\n', secret: 'ABC' } },
    })
    await ask()
    expect(await screen.findByRole('img', { name: /app autenticador/ })).toBeVisible()
    expect(screen.getByText('ABC')).toBeVisible()
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'half' })
    await type('654321')
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f2', code: '654321' })
  })

  it('goes back to the choice', async () => {
    await ask()
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar' }))
    expect(screen.getByText('Administrar o sistema')).toBeVisible()
  })

  it.each([
    ['there is no backend', () => (signedIn = false)],
    ['it does not answer', () => mfa.listFactors.mockResolvedValue({ data: null })],
    [
      'it gives no new one',
      () => {
        mfa.listFactors.mockResolvedValue({ data: { all: [], totp: [] } })
        mfa.enroll.mockResolvedValue({ data: null })
      },
    ],
  ])('says when the code cannot be asked for: %s', async (_, arrange) => {
    arrange()
    await ask()
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para pedir o código')
  })
})

it('refuses, and says when the request is over', async () => {
  answerAuthorizationAction.mockResolvedValue({ ok: false, error: 'Este pedido expirou.' })
  show()
  await userEvent.click(screen.getByRole('button', { name: 'Recusar' }))
  expect(answerAuthorizationAction).toHaveBeenCalledWith({
    authorizationId: 'request-1',
    access: null,
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('Este pedido expirou.')
  expect(leave).not.toHaveBeenCalled()
})

it('asks again even when it was allowed before', async () => {
  render(<AllowedBefore to="https://claude.ai/again?code=x" leave={leave} />)
  expect(screen.getByText('claude.ai')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Cancelar' })).toHaveAttribute('href', '/painel')
  expect(leave).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Conectar' }))
  expect(leave).toHaveBeenCalledWith('https://claude.ai/again?code=x')
})

it('takes this very page there', async () => {
  render(<AllowedBefore to="#voltou" />)
  await userEvent.click(screen.getByRole('button', { name: 'Conectar' }))
  expect(window.location.hash).toBe('#voltou')
})
