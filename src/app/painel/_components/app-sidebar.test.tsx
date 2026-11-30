import { LedgerShell } from '@/features/ledger/ui/ledger-shell'
import { sampleRefs } from '@/features/ledger/ui/test-fixtures'
import { switchSpaceAction } from '@/features/spaces/adapters/actions/spaces'
import type { Space } from '@/features/spaces/core/space'
import type { AppShellAction } from '@cbrl/design'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppSidebar, createActionFor } from './app-sidebar'

const signOut = vi.fn()
let pathname = '/painel'
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  findSimilarAction: vi.fn(() =>
    Promise.resolve({ ok: true, data: { reference: null, candidates: [] } }),
  ),
  categorizeEntriesAction: vi.fn(() => Promise.resolve({ ok: true })),
  loadRulesAction: vi.fn(() => Promise.resolve({ ok: true, data: [] })),
  deleteRuleAction: vi.fn(() => Promise.resolve({ ok: true })),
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
  it('lists the dashboard, calendar, entries, budget and goals, marking the current page', () => {
    renderSidebar()
    const nav = screen.getByRole('navigation', { name: 'Seções' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual([
      'Painel',
      'Calendário',
      'Transações',
      'Orçamento',
      'Objetivos',
    ])
    expect(links[0]).toHaveAttribute('href', '/painel')
    expect(links[1]).toHaveAttribute('href', '/painel/calendario')
    expect(links[0]).toHaveAttribute('data-active', 'true')
    expect(screen.getByText('conteúdo')).toBeInTheDocument()
    // Following a link closes the mobile sheet (a no-op on desktop).
    fireEvent.click(within(nav).getByRole('link', { name: 'Calendário' }))
  })

  it('opens one menu with the account, the spaces and the account actions', async () => {
    renderSidebar()
    await userEvent.click(
      screen.getByRole('button', { name: 'Espaço: Pessoal. Trocar de espaço e abrir a conta' }),
    )
    const menu = await screen.findByRole('menu')
    expect(menu).toHaveTextContent('Ana Souza')
    expect(menu).toHaveTextContent('ana@example.test')
    expect(within(menu).getByText('AS')).toBeInTheDocument()
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((i) => i.textContent?.trim()),
    ).toEqual(['Pessoal', 'Loja', 'Novo espaço', 'ConfiguraçõesCtrl+,', 'Telas antigas', 'Sair'])
    expect(within(menu).getByRole('menuitem', { name: 'Configurações' })).toHaveAttribute(
      'href',
      '#configuracoes/conta',
    )
    expect(within(menu).getByRole('menuitem', { name: 'Telas antigas' })).toHaveAttribute(
      'href',
      '/painel/linha-do-tempo',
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
    pathname = '/painel/transacoes'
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

    it('puts the page create action in the drawer', async () => {
      pathname = '/painel/transacoes'
      renderSidebar()
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Nova transação' }))
      expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
    })

    it('opens the settings from the initials, with the spaces and "Sair"', async () => {
      vi.mocked(switchSpaceAction).mockResolvedValue({ ok: true })
      renderSidebar()
      await userEvent.click(screen.getByRole('button', { name: 'Abrir menu' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Configurações' }))
      expect(window.location.hash).toBe('#configuracoes/conta')
      const sheet = await screen.findByRole('dialog')
      await userEvent.click(within(sheet).getByRole('button', { name: /Pessoal/ }))
      expect(switchSpaceAction).not.toHaveBeenCalled()
      await userEvent.click(within(sheet).getByRole('button', { name: /Loja/ }))
      expect(switchSpaceAction).toHaveBeenCalledWith('s2')
      await userEvent.click(within(sheet).getByRole('button', { name: 'Novo espaço' }))
      expect(await screen.findByRole('dialog', { name: 'Novo espaço' })).toBeInTheDocument()
      await userEvent.keyboard('{Escape}')
      await userEvent.click(within(sheet).getByRole('button', { name: 'Sair' }))
      expect(signOut).toHaveBeenCalled()
    })
  })
})

const select = (action: AppShellAction | undefined) => {
  if (action !== undefined && 'onSelect' in action) action.onSelect()
}

describe('createActionFor', () => {
  it('maps each page to its own create flow', () => {
    const openNew = vi.fn()
    select(createActionFor('/painel/calendario/2026-11', openNew))
    expect(openNew).toHaveBeenCalledOnce()
    expect(createActionFor('/painel/transacoes', openNew)?.label).toBe('Nova transação')
    const goal = vi.fn()
    window.addEventListener('fluxi:new-goal', goal)
    const action = createActionFor('/painel/objetivos', openNew)
    expect(action?.label).toBe('Novo objetivo')
    select(action)
    expect(goal).toHaveBeenCalledOnce()
    window.removeEventListener('fluxi:new-goal', goal)
    expect(createActionFor('/painel', openNew)).toBeUndefined()
    expect(createActionFor('/painel/orcamento', openNew)).toBeUndefined()
  })
})
