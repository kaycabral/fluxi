import { NEVER_CHECKED } from '@/features/bank-feed/core/health'
import type { AccountsData } from '@/features/ledger/adapters/actions/accounts'
import type { ActionResult } from '@/features/ledger/core/action-result'
import type { CategorizationRule } from '@/features/ledger/core/similar'
import type { ConnectionsData } from '@/features/spaces/adapters/actions/spaces'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsModal, settingsHash } from './settings-modal'

type Loaded = { ok: true; data: ConnectionsData } | { ok: false; error: string }
const loadConnectionsAction = vi.fn<() => Promise<Loaded>>()
const assignFeedItemAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
type RulesLoaded = { ok: true; data: CategorizationRule[] } | { ok: false; error: string }
const loadRulesAction = vi.fn<() => Promise<RulesLoaded>>()
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  loadRulesAction: () => loadRulesAction(),
  deleteRuleAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/rename', () => ({
  findSamePartyAction: vi.fn(() => Promise.resolve({ ok: false, error: 'n/a' })),
  renameEntriesAction: vi.fn(),
  rememberPartyCategoryAction: vi.fn(),
}))
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  loadConnectionsAction: () => loadConnectionsAction(),
  assignFeedItemAction: (i: unknown) => assignFeedItemAction(i),
}))
type AccountsLoaded = { ok: true; data: AccountsData } | { ok: false; error: string }
const loadAccountsAction = vi.fn<() => Promise<AccountsLoaded>>()
const setAccountArchivedAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const renameAccountAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
vi.mock('@/features/ledger/adapters/actions/accounts', () => ({
  loadAccountsAction: () => loadAccountsAction(),
  setAccountArchivedAction: (i: unknown) => setAccountArchivedAction(i),
  renameAccountAction: (i: unknown) => renameAccountAction(i),
}))
type DeleteResult = { ok: true } | { ok: false; error: string }
const deleteAccountAction = vi.fn<() => Promise<DeleteResult>>()
vi.mock('@/features/account/adapters/actions/account', () => ({
  deleteAccountAction: () => deleteAccountAction(),
}))
const signOut = vi.fn<() => Promise<void>>()
vi.mock('@/hooks/use-sign-out', () => ({ useSignOut: () => signOut }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const PERSONAL = { id: '00000000-0000-4000-8000-000000000001', name: 'Pessoal' } as const
const DATA: ConnectionsData = {
  connections: [
    {
      itemId: 'i1',
      label: 'Nubank',
      spaceId: PERSONAL.id,
      spaceSource: 'manual',
      suggestedSpaceName: null,
      accounts: [],
      transactionCount: 0,
      feedAccounts: [],
      status: NEVER_CHECKED,
    },
  ],
  spaces: [{ ...PERSONAL, kind: 'personal', icon: 'user', archived: false }],
  accounts: [],
}

const ACCOUNT = { name: 'Ana Souza', email: 'ana@example.com', avatarUrl: null }

function openAt(hash: string) {
  window.history.replaceState(null, '', `/painel${hash}`)
  render(<SettingsModal account={ACCOUNT} />)
}

afterEach(() => {
  vi.resetAllMocks()
  window.history.replaceState(null, '', '/painel')
})

describe('SettingsModal', () => {
  it('stays closed without the settings fragment', () => {
    openAt('')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(loadConnectionsAction).not.toHaveBeenCalled()
  })

  it('says so when the spaces could not be read for the switcher', async () => {
    openAt('#configuracoes/espacos')
    expect(await screen.findByText('Não foi possível carregar os espaços.')).toBeInTheDocument()
  })

  it('opens on #configuracoes/conexoes with the sections nav and the connections', async () => {
    loadConnectionsAction.mockResolvedValue({ ok: true, data: DATA })
    openAt(settingsHash('conexoes'))
    const dialog = await screen.findByRole('region', { name: 'Conexões' })
    expect(
      within(screen.getByRole('navigation', { name: 'Seções de configuração' })).getByRole(
        'button',
        { name: 'Conexões' },
      ),
    ).toHaveAttribute('aria-current', 'page')
    expect(await within(dialog).findByRole('combobox', { name: 'Espaço de Nubank' })).toBeVisible()

    // Picking the section keeps the fragment; pausing reloads the data.
    await userEvent.click(screen.getByRole('button', { name: 'Conexões' }))
    expect(window.location.hash).toBe('#configuracoes/conexoes')
    assignFeedItemAction.mockResolvedValue({ ok: true })
    await userEvent.click(screen.getByRole('combobox', { name: 'Espaço de Nubank' }))
    await userEvent.click(
      await screen.findByRole('option', { name: 'Sem espaço (não sincroniza)' }),
    )
    await waitFor(() => expect(loadConnectionsAction).toHaveBeenCalledTimes(2))

    // Closing clears the fragment.
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(window.location.hash).toBe('')
  })

  it('shows the theme choice under Aparência without loading anything', async () => {
    openAt(settingsHash('aparencia'))
    const dialog = await screen.findByRole('region', { name: 'Aparência' })
    expect(within(dialog).getByRole('radiogroup', { name: 'Tema' })).toBeVisible()
    expect(loadConnectionsAction).not.toHaveBeenCalled()
  })

  it('edits the current space under Espaço without loading anything', async () => {
    window.history.replaceState(null, '', `/painel${settingsHash('espaco')}`)
    render(
      <SettingsModal
        account={ACCOUNT}
        space={{ ...PERSONAL, kind: 'personal', icon: 'user', archived: false }}
      />,
    )
    const section = await screen.findByRole('region', { name: 'Espaço' })
    expect(within(section).getByRole('textbox', { name: 'Nome' })).toHaveValue('Pessoal')
    expect(within(section).getByRole('radio', { name: 'Pessoa' })).toBeChecked()
    expect(loadConnectionsAction).not.toHaveBeenCalled()
  })

  it('shows the profile under Conta, with no sign-out (that stays in the user menu)', async () => {
    openAt(settingsHash('conta'))
    const section = await screen.findByRole('region', { name: 'Conta' })
    expect(section).toHaveTextContent('Ana Souza')
    expect(section).toHaveTextContent('ana@example.com')
    expect(within(section).queryByRole('button', { name: /Sair/ })).not.toBeInTheDocument()
  })

  it('deletes the account after confirming, then signs out', async () => {
    deleteAccountAction.mockResolvedValue({ ok: true })
    signOut.mockResolvedValue(undefined)
    openAt(settingsHash('conta'))
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir conta' }))
    const confirm = await screen.findByRole('alertdialog')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Excluir conta' }))
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce())
    expect(deleteAccountAction).toHaveBeenCalledOnce()
  })

  it('keeps the session when the deletion fails', async () => {
    deleteAccountAction.mockResolvedValue({ ok: false, error: 'Falhou.' })
    openAt(settingsHash('conta'))
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir conta' }))
    const confirm = await screen.findByRole('alertdialog')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Excluir conta' }))
    await waitFor(() => expect(deleteAccountAction).toHaveBeenCalledOnce())
    expect(signOut).not.toHaveBeenCalled()
  })

  it('ignores an unknown section and a load that ends after closing', async () => {
    openAt('#configuracoes/perfil')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    let finish: (value: Loaded) => void = () => undefined
    loadConnectionsAction.mockReturnValue(
      new Promise<Loaded>((resolve) => {
        finish = resolve
      }),
    )
    act(() => {
      window.location.hash = settingsHash('conexoes')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(await screen.findByLabelText('Carregando')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await act(async () => {
      finish({ ok: true, data: DATA })
      await Promise.resolve()
    })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('follows the fragment and retries when loading fails', async () => {
    loadConnectionsAction.mockRejectedValueOnce(new Error('db down'))
    openAt('')
    act(() => {
      window.location.hash = settingsHash('conexoes')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(await screen.findByText('Não foi possível carregar as conexões.')).toBeInTheDocument()
    loadConnectionsAction.mockResolvedValue({ ok: false, error: 'Sessão expirada.' })
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Sessão expirada.')).toBeInTheDocument()
  })

  it('manages the accounts of the space: rename, archive with a warning, unarchive', async () => {
    const BANK = '00000000-0000-4000-8000-0000000000b1'
    loadAccountsAction.mockResolvedValue({
      ok: true,
      data: {
        banks: [{ id: BANK, name: 'BTG', sort: 0, archived: false }],
        accounts: [
          {
            id: 'a1',
            bankId: BANK,
            name: 'Conta',
            type: 'checking',
            archived: false,
            balanceCents: 123456,
            connected: false,
          },
          {
            id: 'a2',
            bankId: BANK,
            name: 'Cartão',
            type: 'credit',
            archived: false,
            balanceCents: -5000,
            connected: true,
          },
          {
            id: 'a3',
            bankId: BANK,
            name: 'Antiga',
            type: 'checking',
            archived: true,
            balanceCents: 0,
            connected: false,
          },
        ],
      },
    })
    setAccountArchivedAction.mockResolvedValue({ ok: true })
    renameAccountAction.mockResolvedValue({ ok: true })
    openAt(settingsHash('contas'))
    const dialog = await screen.findByRole('region', { name: 'Contas bancárias' })
    const btg = await within(dialog).findByRole('list', { name: 'BTG' })
    expect(within(btg).getByText(/Conta corrente · saldo hoje/)).toBeInTheDocument()
    expect(within(btg).getByRole('button', { name: 'Arquivar Cartão' })).toBeDisabled()

    await userEvent.click(within(btg).getByRole('button', { name: 'Renomear Conta' }))
    const input = within(btg).getByLabelText('Nome de Conta')
    await userEvent.clear(input)
    await userEvent.type(input, 'Conta BTG{Enter}')
    await waitFor(() =>
      expect(renameAccountAction).toHaveBeenCalledWith({ id: 'a1', name: 'Conta BTG' }),
    )

    await userEvent.click(within(btg).getByRole('button', { name: 'Arquivar Conta' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Arquivar “Conta”?' })
    expect(within(confirm).getByText(/deixam de contar em qualquer lugar/)).toBeInTheDocument()
    await userEvent.click(within(confirm).getByRole('button', { name: 'Arquivar' }))
    await waitFor(() =>
      expect(setAccountArchivedAction).toHaveBeenCalledWith({ id: 'a1', archived: true }),
    )

    await userEvent.click(within(dialog).getByRole('button', { name: 'Mostrar (1)' }))
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Desarquivar Antiga' }))
    await waitFor(() =>
      expect(setAccountArchivedAction).toHaveBeenCalledWith({ id: 'a3', archived: false }),
    )
  })

  it('offers to retry when the accounts cannot be loaded', async () => {
    loadAccountsAction.mockRejectedValue(new Error('down'))
    openAt(settingsHash('contas'))
    const dialog = await screen.findByRole('region', { name: 'Contas bancárias' })
    expect(await within(dialog).findByText('Não foi possível carregar as contas.')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
  })

  it('lists the rules of the space', async () => {
    loadRulesAction.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 'r1',
          pattern: 'atm veneza',
          merchantKey: null,
          minCents: 800,
          maxCents: 1500,
          categoryId: 'c1',
          categoryName: 'Padaria',
          budgetGroup: null,
          budgetGroupName: null,
        },
      ],
    })
    openAt(settingsHash('regras'))
    const dialog = await screen.findByRole('region', { name: 'Regras' })
    expect(await within(dialog).findByText('“atm veneza”')).toBeVisible()
  })

  it('offers to retry when the rules cannot be loaded', async () => {
    loadRulesAction.mockRejectedValue(new Error('down'))
    openAt(settingsHash('regras'))
    const dialog = await screen.findByRole('region', { name: 'Regras' })
    expect(await within(dialog).findByText('Não foi possível carregar as regras.')).toBeVisible()
  })
})
