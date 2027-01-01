import { LedgerShell } from '@/features/ledger/ui/ledger-shell'
import { sampleRefs } from '@/features/ledger/ui/test-fixtures'
import { switchSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import type { Space } from '@/features/spaces/core/space'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppSidebar } from './app-sidebar'

const signOut = vi.fn()
let pathname = '/painel'
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
  unmarkPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
}))
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  findSimilarAction: vi.fn(() =>
    Promise.resolve({ ok: true, data: { reference: null, candidates: [] } }),
  ),
  categorizeEntriesAction: vi.fn(() => Promise.resolve({ ok: true })),
  loadRulesAction: vi.fn(() => Promise.resolve({ ok: true, data: [] })),
  deleteRuleAction: vi.fn(() => Promise.resolve({ ok: true })),
}))
vi.mock('@/features/ledger/adapters/actions/rename', () => ({
  findSamePartyAction: vi.fn(() => Promise.resolve({ ok: false, error: 'n/a' })),
  renameEntriesAction: vi.fn(),
  rememberPartyCategoryAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/undo', () => ({
  undoAction: vi.fn(),
  forgetUndoAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/accounts', () => ({
  loadAccountsAction: vi.fn(),
  renameAccountAction: vi.fn(),
  setAccountArchivedAction: vi.fn(),
}))
vi.mock('@/features/account/adapters/actions/account', () => ({ deleteAccountAction: vi.fn() }))
vi.mock('@/hooks/use-sign-out', () => ({ useSignOut: () => signOut }))
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({
  createEntryAction: vi.fn(),
  updateEntryAction: vi.fn(),
  deleteEntryAction: vi.fn(),
  changeDayAction: vi.fn(),
}))

vi.mock('@/features/spaces/adapters/actions/connect-bank', () => ({
  startConnectionAction: vi.fn(),
  rememberConnectionAction: vi.fn(),
  findConnectionAction: vi.fn(),
}))
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  switchSpaceAction: vi.fn(),
  createSpaceAction: vi.fn(),
  archiveSpaceAction: vi.fn(),
  assignFeedItemAction: vi.fn(),
  loadConnectionsAction: () => Promise.resolve({ ok: true, data: { connections: [], spaces: [] } }),
}))

const PERSONAL = {
  id: 's1',
  name: 'Pessoal',
  kind: 'personal',
  icon: 'user',
  archived: false,
} as const
const WORK = { id: 's2', name: 'Loja', kind: 'business', icon: 'store', archived: false } as const

function renderSidebar(legacyScreens = true, defaultOpen = true, current: Space | null = PERSONAL) {
  return render(
    <LedgerShell refs={sampleRefs()}>
      <AppSidebar
        legacyScreens={legacyScreens}
        defaultOpen={defaultOpen}
        account={{ name: 'Ana Souza', email: 'ana@example.test', avatarUrl: null }}
        spaces={current === null ? null : { current, all: [PERSONAL, WORK] }}
      >
        <p>conteúdo</p>
      </AppSidebar>
    </LedgerShell>,
  )
}

describe('AppSidebar', () => {
  it('opens the search palette with Ctrl+K, listing the pages and key actions', async () => {
    renderSidebar()
    await userEvent.keyboard('{Control>}k{/Control}')
    const palette = await screen.findByRole('dialog', { name: 'Procurar' })
    expect(within(palette).getByRole('option', { name: /Patrimônio/ })).toBeInTheDocument()
    await userEvent.click(within(palette).getByRole('option', { name: /Nova transação/ }))
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
  })

  it('opens a new transaction from the "+" on the Transações row', async () => {
    renderSidebar()
    expect(screen.queryByRole('button', { name: 'Nova transação em Painel' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Nova transação em Transações' }))
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
  })

  it('opens the settings with Ctrl+, and ignores a bare comma', async () => {
    renderSidebar()
    await userEvent.keyboard(',')
    expect(window.location.hash).not.toContain('configuracoes')
    await userEvent.keyboard('{Control>},{/Control}')
    expect(window.location.hash).toBe('#configuracoes/conta')
    window.location.hash = ''
  })

  it('opens the search palette from the sidebar "Procurar" row', async () => {
    renderSidebar()
    await userEvent.click(screen.getByRole('button', { name: /Procurar/ }))
    expect(await screen.findByRole('dialog', { name: 'Procurar' })).toBeInTheDocument()
  })

  it('goes to a page from the search palette', async () => {
    renderSidebar()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.click(await screen.findByRole('option', { name: /Orçamento/ }))
    expect(screen.queryByRole('dialog', { name: 'Procurar' })).not.toBeInTheDocument()
  })

  it('lists the dashboard, the transactions, budget and goals, marking the current page', () => {
    renderSidebar()
    const nav = screen.getByRole('navigation', { name: 'Seções' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual([
      'Painel',
      'Transações',
      'Assinaturas',
      'Orçamento',
      'Objetivos',
      'Patrimônio',
    ])
    expect(links[0]).toHaveAttribute('href', '/painel')
    expect(links[1]).toHaveAttribute('href', '/transacoes')
    expect(links[0]).toHaveAttribute('data-active', 'true')
    expect(screen.getByText('conteúdo')).toBeInTheDocument()
    // Following a link closes the mobile sheet (a no-op on desktop).
    fireEvent.click(within(nav).getByRole('link', { name: 'Transações' }))
  })

  it('opens one menu with the account, the spaces and the account actions', async () => {
    renderSidebar()
    await userEvent.click(
      screen.getByRole('button', { name: 'Espaço: Pessoal. Trocar de espaço e abrir a conta' }),
    )
    const menu = await screen.findByRole('menu')
    expect(menu).toHaveTextContent('Ana Souza')
    expect(menu).toHaveTextContent('ana@example.test')
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((i) => i.textContent?.trim()),
    ).toEqual(['Pessoal', 'Loja'])
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent?.trim()),
    ).toEqual(['Novo espaço', 'ConfiguraçõesCtrl+,', 'Telas antigas', 'Sair'])
    expect(within(menu).getByRole('menuitem', { name: 'Configurações' })).toHaveAttribute(
      'href',
      '#configuracoes/conta',
    )
    expect(within(menu).getByRole('menuitem', { name: 'Telas antigas' })).toHaveAttribute(
      'href',
      '/linha-do-tempo',
    )
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Configurações' }))
    expect(
      within(await screen.findByRole('region', { name: 'Conta' })).getByText('Perfil'),
    ).toBeVisible()
    window.history.replaceState(null, '', '/painel')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(
      screen.getByRole('button', { name: 'Espaço: Pessoal. Trocar de espaço e abrir a conta' }),
    )
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sair' }))
    expect(signOut).toHaveBeenCalledOnce()
  })

  it('has no brand on top and puts the space menu at the bottom, never in the header', () => {
    renderSidebar(true, true, WORK)
    // No brand on top of the sidebar, as in the Claude app.
    expect(screen.queryByRole('link', { name: /Fluxi/ })).not.toBeInTheDocument()
    const trigger = screen.getByRole('button', {
      name: 'Espaço: Loja. Trocar de espaço e abrir a conta',
    })
    expect(trigger).toHaveTextContent('LojaAna Souza')
    expect(screen.getByRole('banner')).not.toHaveTextContent('Loja')
  })

  it('keeps the account menu when the spaces could not be read', async () => {
    renderSidebar(true, true, null)
    await userEvent.click(screen.getByRole('button', { name: 'Conta' }))
    const menu = await screen.findByRole('menu')
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent?.trim()),
    ).toEqual(['ConfiguraçõesCtrl+,', 'Telas antigas', 'Sair'])
  })

  it('hides the old screens when they are off (production)', async () => {
    renderSidebar(false)
    await userEvent.click(screen.getByRole('button', { name: /Trocar de espaço/ }))
    await screen.findByRole('menu')
    expect(screen.queryByRole('menuitem', { name: 'Telas antigas' })).not.toBeInTheDocument()
  })

  it('leaves creating entries to the pages (no "Criar" in the header)', () => {
    renderSidebar()
    const header = screen.getByRole('banner')
    expect(within(header).queryByRole('button', { name: /Criar|Nova transação/ })).toBeNull()
  })

  it('remembers each toggle of the sidebar in this browser', async () => {
    window.history.replaceState(null, '', '/painel')
    const { unmount } = renderSidebar(true, false)
    // Started collapsed (as the cookie said), so the toggle expands it.
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar barra lateral' }))
    expect(document.cookie).toContain('fluxi_sidebar=open')
    unmount()
    renderSidebar()
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar barra lateral' }))
    expect(document.cookie).toContain('fluxi_sidebar=collapsed')
  })

  it('leaves "Criar" to pages that put it beside their title', () => {
    pathname = '/transacoes'
    renderSidebar()
    expect(screen.queryByRole('button', { name: 'Criar' })).not.toBeInTheDocument()
    pathname = '/painel'
  })

  describe('on a phone', () => {
    const desktopWidth = window.innerWidth
    beforeEach(() => {
      window.innerWidth = 390
    })
    afterEach(() => {
      window.innerWidth = desktopWidth
      window.history.replaceState(null, '', '/painel')
      pathname = '/painel'
    })

    it('names the drawer card after the account when the space is unknown', async () => {
      renderSidebar(true, true, null)
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
      expect(
        await screen.findByRole('button', { name: 'Configurações — Ana Souza, Ana Souza' }),
      ).toBeInTheDocument()
    })

    it('shows a business space on the settings card', async () => {
      renderSidebar(true, true, WORK)
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
      await userEvent.click(await screen.findByRole('button', { name: /^Configurações — Loja/ }))
      const sheet = await screen.findByRole('dialog')
      expect(within(sheet).getByText('Empresa')).toBeInTheDocument()
    })

    it('keeps the create action out of the drawer (each page floats its own)', async () => {
      pathname = '/transacoes'
      renderSidebar()
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
      const drawer = within(await screen.findByRole('dialog'))
      expect(drawer.queryByRole('button', { name: 'Nova transação' })).toBeNull()
    })

    it('opens the settings from the drawer card, with "Sair" and the space switcher', async () => {
      vi.mocked(switchSpaceAction).mockResolvedValue({ ok: true })
      renderSidebar()
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
      await userEvent.click(await screen.findByRole('button', { name: /^Configurações — / }))
      expect(window.location.hash).toBe('#configuracoes/conta')
      const sheet = await screen.findByRole('dialog')
      await userEvent.click(within(sheet).getByRole('button', { name: 'Sair' }))
      expect(signOut).toHaveBeenCalled()
      // The space card opens the switcher (Oilio's business/unit card).
      await userEvent.click(within(sheet).getByRole('button', { name: /Pessoal/ }))
      expect(window.location.hash).toBe('#configuracoes/espacos')
      await userEvent.click(within(sheet).getByRole('button', { name: /Pessoal/ }))
      expect(switchSpaceAction).not.toHaveBeenCalled()
      await userEvent.click(within(sheet).getByRole('button', { name: 'Novo espaço' }))
      expect(await screen.findByRole('dialog', { name: 'Novo espaço' })).toBeInTheDocument()
      await userEvent.keyboard('{Escape}')
      // Switching spaces closes the settings: the change reads as applied.
      await userEvent.click(within(sheet).getByRole('button', { name: /Loja/ }))
      expect(switchSpaceAction).toHaveBeenCalledWith('s2')
      await waitFor(() => expect(window.location.hash).toBe(''))
    })
  })
})
