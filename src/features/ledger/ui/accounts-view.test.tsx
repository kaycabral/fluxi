import { INITIAL_FORM_STATE, type FormState } from '@/features/ledger/core/action-result'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountsView, type AccountsViewProps } from './accounts-view'
import { IDS, sampleData, sampleDataWithBenefit } from './test-fixtures'

const saveBankAction = vi.fn<(prev: FormState, data: FormData) => Promise<FormState>>()
const saveAccountAction = vi.fn<(prev: FormState, data: FormData) => Promise<FormState>>()
vi.mock('@/features/ledger/adapters/actions/accounts', () => ({
  saveBankAction: (p: FormState, d: FormData) => saveBankAction(p, d),
  saveAccountAction: (p: FormState, d: FormData) => saveAccountAction(p, d),
}))
const toast = { success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }
vi.mock('sonner', () => ({
  toast: { success: (m: string) => toast.success(m), error: (m: string) => toast.error(m) },
}))

vi.mock('@/lib/uuid', () => ({ newId: () => NEW_ID }))
const NEW_ID = '00000000-0000-4000-8000-00000000ff01'

function props(overrides: Partial<AccountsViewProps> = {}): AccountsViewProps {
  const data = sampleData()
  return {
    banks: data.banks,
    accounts: data.accounts,
    firstMonth: '2026-12',
    laterMonth: '2027-12',
    firstClosing: { [IDS.cc]: 50000, [IDS.card]: -1000, [IDS.nucc]: 20000, [IDS.old]: 0 },
    laterClosing: null,
    ...overrides,
  }
}

const ok: FormState = { ok: true, error: null, savedAt: 1 }

beforeEach(() => {
  saveBankAction.mockResolvedValue(ok)
  saveAccountAction.mockResolvedValue(ok)
})
afterEach(() => vi.clearAllMocks())

const formOf = (mock: typeof saveBankAction) =>
  Object.fromEntries(mock.mock.calls.at(-1)?.[1] ?? new FormData())

describe('AccountsView', () => {
  it('lists banks with their accounts and balances', () => {
    render(<AccountsView {...props()} />)
    const btg = screen.getByRole('region', { name: 'BTG' })
    expect(within(btg).getByRole('button', { name: /Cartão/ })).toHaveTextContent('-R$ 10,00')
    expect(screen.getByRole('region', { name: 'Nubank' })).toBeInTheDocument()
    expect(screen.getAllByText('fim de dez/26').length).toBeGreaterThan(0)
  })

  it('totals every active account, benefits included', () => {
    const data = sampleDataWithBenefit()
    render(
      <AccountsView
        {...props({
          banks: data.banks,
          accounts: data.accounts,
          firstClosing: {
            [IDS.cc]: 50000,
            [IDS.card]: -1000,
            [IDS.nucc]: 20000,
            [IDS.old]: 99999,
            [IDS.va]: 30000,
          },
        })}
      />,
    )
    // Archived accounts stay out; benefit accounts count like any other.
    expect(screen.getByText('R$ 990,00')).toBeInTheDocument()
    expect(screen.getByText('Saldo total no fim de dez/27')).toBeInTheDocument()
  })

  it('renames a bank in a dialog', async () => {
    render(<AccountsView {...props()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Renomear BTG' }))
    const dialog = await screen.findByRole('dialog', { name: 'Renomear banco' })
    await userEvent.clear(within(dialog).getByLabelText('Nome'))
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'BTG Pactual')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(saveBankAction).toHaveBeenCalledOnce())
    expect(formOf(saveBankAction)).toEqual({ id: IDS.btg, name: 'BTG Pactual' })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Banco salvo.'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('edits and archives an account, and reports errors', async () => {
    saveAccountAction.mockResolvedValueOnce({
      ...INITIAL_FORM_STATE,
      error: 'Saldo inicial inválido.',
    })
    render(<AccountsView {...props()} />)
    await userEvent.click(screen.getByRole('button', { name: /Cartão/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Cartão' })
    await userEvent.clear(within(dialog).getByLabelText('Saldo inicial'))
    await userEvent.type(within(dialog).getByLabelText('Saldo inicial'), 'abc')
    await userEvent.click(within(dialog).getByRole('switch', { name: 'Ativa' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Saldo inicial inválido.'))
    expect(formOf(saveAccountAction)).toMatchObject({ id: IDS.card, openingBalance: 'abc' })
    expect(formOf(saveAccountAction).active).toBeUndefined()

    // The button is back from its pending state before the second try.
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Conta salva.'))
  })

  it('creates a bank and an account with fresh ids', async () => {
    render(<AccountsView {...props()} />)
    await userEvent.click(screen.getAllByRole('button', { name: 'Novo banco' })[0]!)
    let dialog = await screen.findByRole('dialog', { name: 'Novo banco' })
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Inter')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar' }))
    await waitFor(() => expect(saveBankAction).toHaveBeenCalledOnce())
    expect(formOf(saveBankAction)).toEqual({ id: NEW_ID, name: 'Inter', intent: 'create' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const nubank = screen.getByRole('region', { name: 'Nubank' })
    await userEvent.click(within(nubank).getByRole('button', { name: 'Nova conta' }))
    dialog = await screen.findByRole('dialog', { name: 'Nova conta' })
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Poupança')
    await userEvent.type(within(dialog).getByLabelText('Saldo inicial'), '100')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar' }))
    await waitFor(() => expect(saveAccountAction).toHaveBeenCalledOnce())
    expect(formOf(saveAccountAction)).toMatchObject({
      id: NEW_ID,
      intent: 'create',
      bankId: IDS.nu,
      name: 'Poupança',
      type: 'checking',
      openingBalance: '100',
    })
  })

  it('invites to create the first bank', async () => {
    render(<AccountsView {...props({ banks: [], accounts: [] })} />)
    expect(screen.getByText('Nenhum banco ainda')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Novo banco' }).at(-1)!)
    const dialog = await screen.findByRole('dialog', { name: 'Novo banco' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('picks another bank and type for a new account, and closes untouched', async () => {
    render(<AccountsView {...props()} />)
    const btg = screen.getByRole('region', { name: 'BTG' })
    await userEvent.click(within(btg).getByRole('button', { name: 'Nova conta' }))
    const dialog = await screen.findByRole('dialog', { name: 'Nova conta' })
    await userEvent.click(within(dialog).getByLabelText('Banco'))
    await userEvent.click(await screen.findByRole('option', { name: 'Nubank' }))
    await userEvent.click(within(dialog).getByLabelText('Tipo'))
    await userEvent.click(await screen.findByRole('option', { name: 'Investimento' }))
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Reserva')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Criar' }))
    await waitFor(() => expect(saveAccountAction).toHaveBeenCalledOnce())
    expect(formOf(saveAccountAction)).toMatchObject({ bankId: IDS.nu, type: 'investment' })

    await userEvent.click(within(btg).getByRole('button', { name: /Cartão/ }))
    const edit = await screen.findByRole('dialog', { name: 'Cartão' })
    await userEvent.click(within(edit).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})
