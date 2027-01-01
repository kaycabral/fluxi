import type { ActionResult } from '@/features/ledger/core/action-result'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectionsSettings } from './connections-settings'

const bring = vi.fn<(input: unknown) => Promise<ActionResult>>()
const add = vi.fn<(input: unknown) => Promise<ActionResult>>()
const remove = vi.fn<() => Promise<ActionResult>>()
const find = vi.fn<(id: unknown) => Promise<unknown>>()
vi.mock('@/features/spaces/adapters/actions/connect-bank', () => ({
  bringPluggyAccessAction: (i: unknown) => bring(i),
  addOwnBankAction: (i: unknown) => add(i),
  removePluggyAccessAction: () => remove(),
  findConnectionAction: (i: unknown) => find(i),
}))
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({}))
vi.mock('@/features/ledger/adapters/actions/accounts', () => ({}))
const toast = vi.hoisted(() => ({
  loading: vi.fn(() => 'toast'),
  success: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
}))
vi.mock('sonner', () => ({ toast }))

const onChanged = vi.fn()
/** The screen with the banks read by `access`. */
const show = (access: ComponentProps<typeof ConnectionsSettings>['access']) =>
  render(
    <ConnectionsSettings
      connections={[]}
      spaces={[]}
      banks={[]}
      accounts={[]}
      access={access}
      onChanged={onChanged}
    />,
  )

async function openDialog() {
  // With no bank yet, the way in is on the screen itself, not only in the "+".
  await userEvent.click(screen.getByRole('button', { name: 'Conectar banco' }))
  return screen.findByRole('dialog', { name: 'Conectar banco' })
}

const ID = '11111111-1111-4111-8111-111111111111'
const BANK = '22222222-2222-4222-8222-222222222222'

beforeEach(() => {
  find.mockResolvedValue({ bank: 'Nubank', otherSpace: null })
})
afterEach(() => {
  vi.resetAllMocks()
})

describe('an access of their own', () => {
  it('takes the key with the first bank, then tells when it arrives', async () => {
    bring.mockResolvedValue({ ok: true })
    show('none')
    expect(screen.queryByText('Sua chave de acesso')).not.toBeInTheDocument()
    const dialog = within(await openDialog())
    expect(dialog.getByRole('link', { name: 'Pluggy Passport' })).toHaveAttribute(
      'href',
      'https://passport.pluggy.ai',
    )
    const submit = dialog.getByRole('button', { name: 'Conectar' })
    await userEvent.type(dialog.getByLabelText('Client ID'), ` ${ID} `)
    await userEvent.type(dialog.getByLabelText(/Código do banco/), BANK)
    expect(submit).toBeDisabled()
    const secret = dialog.getByLabelText('Client Secret')
    expect(secret).toHaveAttribute('type', 'password')
    await userEvent.type(secret, 'passport-secret-1234')
    await userEvent.click(submit)
    await waitFor(() =>
      expect(bring).toHaveBeenCalledWith({
        clientId: ID,
        clientSecret: 'passport-secret-1234',
        itemId: BANK,
      }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
  })

  it('stays open with what was typed when Pluggy refuses it', async () => {
    bring.mockResolvedValue({ ok: false, error: 'A Pluggy não aceitou essa chave.' })
    show('refused')
    expect(screen.getByText(/não aceita mais esta chave/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Opções da chave' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Trocar chave' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Conectar banco' }))
    await userEvent.type(dialog.getByLabelText('Client ID'), ID)
    await userEvent.type(dialog.getByLabelText('Client Secret'), 'passport-secret-1234')
    await userEvent.type(dialog.getByLabelText(/Código do banco/), BANK)
    await userEvent.click(dialog.getByRole('button', { name: 'Conectar' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('A Pluggy não aceitou essa chave.'),
    )
    expect(dialog.getByLabelText('Client ID')).toHaveValue(ID)
  })

  it('with a key already there, another bank takes only its code', async () => {
    add.mockResolvedValue({ ok: true })
    show('active')
    const dialog = within(await openDialog())
    expect(dialog.queryByLabelText('Client Secret')).not.toBeInTheDocument()
    await userEvent.type(dialog.getByLabelText(/Código do banco/), BANK)
    await userEvent.click(dialog.getByRole('button', { name: 'Conectar' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith(BANK))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // Given up: nothing is sent.
    await userEvent.click(within(await openDialog()).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(add).toHaveBeenCalledTimes(1)
  })

  it('removes the key only once confirmed', async () => {
    remove.mockResolvedValue({ ok: true })
    show('active')
    await userEvent.click(screen.getByRole('button', { name: 'Opções da chave' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remover chave' }))
    const confirm = within(await screen.findByRole('alertdialog', { name: 'Remover a chave?' }))
    expect(remove).not.toHaveBeenCalled()
    await userEvent.click(confirm.getByRole('button', { name: 'Remover' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(toast.success).toHaveBeenCalledWith('Chave removida.')
  })
})
