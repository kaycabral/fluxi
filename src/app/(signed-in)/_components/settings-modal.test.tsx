import type { AgentsData } from '@/features/agents/adapters/actions/agents'
import { NEVER_CHECKED } from '@/features/bank-feed/core/health'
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
type AgentsLoaded = { ok: true; data: AgentsData } | { ok: false; error: string }
type RulesLoaded = { ok: true; data: CategorizationRule[] } | { ok: false; error: string }
const loadRulesAction = vi.fn<() => Promise<RulesLoaded>>()
vi.mock('@/features/spaces/adapters/actions/connect-bank', () => ({}))
const loadAgentsAction = vi.fn<() => Promise<AgentsLoaded>>()
vi.mock('@/features/agents/adapters/actions/agents', () => ({
  loadAgentsAction: () => loadAgentsAction(),
}))
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  loadRulesAction: () => loadRulesAction(),
  deleteRuleAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/rename', () => ({
  findSamePartyAction: vi.fn(() => Promise.resolve({ ok: false, error: 'n/a' })),
  renameEntriesAction: vi.fn(),
  rememberPartyCategoryAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/accounts', () => ({}))
vi.mock('@/features/ledger/adapters/actions/payments', () => ({}))
vi.mock('@/features/ledger/adapters/actions/undo', () => ({}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({}))
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  loadConnectionsAction: () => loadConnectionsAction(),
  assignFeedItemAction: (i: unknown) => assignFeedItemAction(i),
}))
type ConnectCallbacks = { onOpen: () => void; onClose: () => void; onArrived: () => void }
const connect = vi.fn<(callbacks: ConnectCallbacks) => void>()
vi.mock('@/features/spaces/ui/use-connect-bank', () => ({
  useConnectBank: (callbacks: ConnectCallbacks) => ({
    connect: () => {
      connect(callbacks)
      return Promise.resolve()
    },
    starting: false,
  }),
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
const TRIP = { id: '00000000-0000-4000-8000-000000000002', name: 'Viagem' } as const
const DATA: ConnectionsData = {
  connections: [
    {
      itemId: 'i1',
      destinations: [PERSONAL.id, TRIP.id],
      label: 'Nubank',
      spaceId: PERSONAL.id,
      spaceSource: 'manual',
      dataSpaceId: null,
      accounts: [],
      transactionCount: 0,
      feedAccounts: [],
      status: NEVER_CHECKED,
    },
  ],
  spaces: [
    { ...PERSONAL, kind: 'personal', icon: 'user', archived: false },
    { ...TRIP, kind: 'business', icon: 'plane', archived: false },
  ],
  banks: [],
  accounts: [],
  access: 'app',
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

  it('has no space switcher on larger screens (it lives in the account menu)', async () => {
    openAt(settingsHash('aparencia'))
    const nav = await screen.findByRole('navigation', { name: 'Seções de configuração' })
    expect(within(nav).getByRole('button', { name: 'Espaço' })).toBeInTheDocument()
    expect(within(nav).queryByRole('button', { name: /Trocar/ })).not.toBeInTheDocument()
  })

  it('offers agents to everyone', async () => {
    const claudeLink = 'https://claude.ai/connect'
    loadAgentsAction.mockResolvedValue({ ok: true, data: { claudeLink, agents: [] } })
    openAt(settingsHash('aparencia'))
    await userEvent.click(await screen.findByRole('button', { name: 'Agentes de IA' }))
    expect(await screen.findByRole('link', { name: 'Conectar' })).toHaveAttribute(
      'href',
      claudeLink,
    )
  })

  it('says when the agents could not be read', async () => {
    loadAgentsAction.mockRejectedValue(new Error('down'))
    openAt(settingsHash('agentes'))
    expect(await screen.findByText('Não foi possível carregar os agentes.')).toBeInTheDocument()
  })

  it('opens on #configuracoes/conexoes with the sections nav and the connections', async () => {
    loadConnectionsAction.mockResolvedValue({ ok: true, data: DATA })
    openAt(settingsHash('conexoes'))
    const dialog = await screen.findByRole('region', { name: 'Conexões e contas' })
    expect(
      within(screen.getByRole('navigation', { name: 'Seções de configuração' })).getByRole(
        'button',
        { name: 'Conexões e contas' },
      ),
    ).toHaveAttribute('aria-current', 'page')
    expect(await within(dialog).findByRole('combobox', { name: 'Espaço de Nubank' })).toBeVisible()

    // Picking the section keeps the fragment; pausing reloads the data.
    await userEvent.click(screen.getByRole('button', { name: 'Conexões e contas' }))
    expect(window.location.hash).toBe('#configuracoes/conexoes')
    assignFeedItemAction.mockResolvedValue({ ok: true })
    await userEvent.click(screen.getByRole('combobox', { name: 'Espaço de Nubank' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Sem espaço' }))
    await waitFor(() => expect(loadConnectionsAction).toHaveBeenCalledTimes(2))

    // Closing clears the fragment.
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(window.location.hash).toBe('')
  })

  it('gives way to the window of "Conectar banco" and comes back with the new one', async () => {
    loadConnectionsAction.mockResolvedValue({ ok: true, data: DATA })
    openAt(settingsHash('conexoes'))
    await userEvent.click((await screen.findAllByRole('button', { name: 'Adicionar' }))[0]!)
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Conectar banco' }))
    const callbacks = connect.mock.calls[0]?.[0]
    act(() => callbacks?.onOpen())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    act(() => callbacks?.onClose())
    expect(await screen.findByRole('region', { name: 'Conexões e contas' })).toBeInTheDocument()
    await waitFor(() => expect(loadConnectionsAction).toHaveBeenCalledTimes(2))
    act(() => callbacks?.onArrived())
    await waitFor(() => expect(loadConnectionsAction).toHaveBeenCalledTimes(3))
  })

  it('asks for an access of their own to who has none', async () => {
    loadConnectionsAction.mockResolvedValue({
      ok: true,
      data: { ...DATA, connections: [], access: 'none' },
    })
    openAt(settingsHash('conexoes'))
    await userEvent.click((await screen.findAllByRole('button', { name: 'Adicionar' }))[0]!)
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Conectar banco' }))
    expect(await screen.findByLabelText('Client Secret')).toBeInTheDocument()
    expect(connect).not.toHaveBeenCalled()
  })

  it('shows the theme choice under Aparência without loading anything', async () => {
    openAt(settingsHash('aparencia'))
    const dialog = await screen.findByRole('region', { name: 'Aparência' })
    expect(within(dialog).getByRole('radiogroup', { name: 'Tema' })).toBeVisible()
    expect(loadConnectionsAction).not.toHaveBeenCalled()
  })

  it('says so when the space could not be read', async () => {
    openAt(settingsHash('espaco'))
    expect(await screen.findByText('Não foi possível carregar o espaço.')).toBeInTheDocument()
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

  it('opens where the accounts are now from a link to their old section', async () => {
    loadConnectionsAction.mockResolvedValue({ ok: true, data: DATA })
    openAt('#configuracoes/contas')
    const section = await screen.findByRole('region', { name: 'Conexões e contas' })
    expect(await within(section).findByText('Nubank')).toBeInTheDocument()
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
