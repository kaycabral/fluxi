import type { ActionResult } from '@/features/ledger/core/action-result'
import type { Space } from '@/features/spaces/core/space'
import { DropdownMenuItem, SidebarProvider } from '@cbrl/design'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SpaceAccountMenu } from './space-account-menu'
import { SpaceSwitcherList } from './space-switcher'

const actions = {
  switchSpaceAction: vi.fn<(input: unknown) => Promise<ActionResult>>(),
  createSpaceAction: vi.fn<(input: unknown) => Promise<ActionResult>>(),
}
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  archiveSpaceAction: vi.fn<(input: unknown) => Promise<ActionResult>>(),
  switchSpaceAction: (i: unknown) => actions.switchSpaceAction(i),
  createSpaceAction: (i: unknown) => actions.createSpaceAction(i),
}))
const toast = { success: vi.fn<(m: string) => void>(), error: vi.fn<(m: string) => void>() }
vi.mock('sonner', () => ({
  toast: { success: (m: string) => toast.success(m), error: (m: string) => toast.error(m) },
}))

const PERSONAL: Space = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Pessoal',
  kind: 'personal',
  icon: 'user',
  archived: false,
}
const SHOP: Space = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Loja',
  kind: 'business',
  icon: 'store',
  archived: false,
}
const OLD: Space = {
  ...SHOP,
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Antiga',
  archived: true,
}

afterEach(() => {
  vi.resetAllMocks()
  window.localStorage.clear()
})

async function openMenu(current: Space, all: readonly Space[] = [SHOP, PERSONAL, OLD]) {
  render(
    <SidebarProvider>
      <SpaceAccountMenu
        account={{ name: null, email: 'ana@example.test', avatarUrl: null }}
        spaces={{ current, all }}
      >
        <DropdownMenuItem>Sair</DropdownMenuItem>
      </SpaceAccountMenu>
    </SidebarProvider>,
  )
  await userEvent.click(
    screen.getByRole('button', {
      name: `Espaço: ${current.name}. Trocar de espaço e abrir a conta`,
    }),
  )
}

describe('SpaceAccountMenu', () => {
  it('falls back to the product name for an anonymous account', () => {
    render(
      <SidebarProvider>
        <SpaceAccountMenu
          account={{ name: null, email: null, avatarUrl: 'https://a/p.png' }}
          spaces={null}
        >
          <DropdownMenuItem>Sair</DropdownMenuItem>
        </SpaceAccountMenu>
      </SidebarProvider>,
    )
    expect(screen.getByRole('button', { name: 'Conta' })).toHaveTextContent('ContaFluxi')
  })

  it('shows the current space by its icon and name, never a kind badge', async () => {
    await openMenu(SHOP)
    const trigger = screen.getByRole('button', {
      name: 'Espaço: Loja. Trocar de espaço e abrir a conta',
    })
    expect(trigger).toHaveTextContent('Lojaana@example.test')
    expect(within(trigger).getByRole('img', { name: 'Ícone: Loja' })).toBeInTheDocument()
    expect(screen.queryByText('Empresa')).not.toBeInTheDocument()
  })

  it('lists the active spaces, personal first, and switches to another one', async () => {
    actions.switchSpaceAction.mockResolvedValue({ ok: true })
    await openMenu(PERSONAL)
    const names = (role: string) => screen.getAllByRole(role).map((i) => i.textContent?.trim())
    expect(names('menuitemradio')).toEqual(['Pessoal', 'Loja'])
    // Few spaces: no search. Archiving lives in the settings.
    expect(names('menuitem')).toEqual(['Novo espaço', 'Sair'])
    const shop = screen.getByRole('menuitemradio', { name: /Loja/ })
    expect(within(shop).getByRole('img', { name: 'Ícone: Loja' })).toBeInTheDocument()
    expect(screen.getByRole('menuitemradio', { name: /Pessoal/ })).toBeChecked()
    await userEvent.click(shop)
    await waitFor(() => expect(actions.switchSpaceAction).toHaveBeenCalledWith(SHOP.id))
  })

  it('does not switch to the current space', async () => {
    await openMenu(PERSONAL)
    await userEvent.click(screen.getByRole('menuitemradio', { name: /Pessoal/ }))
    expect(actions.switchSpaceAction).not.toHaveBeenCalled()
  })

  it('creates a space with any name and the chosen icon from "Novo espaço"', async () => {
    actions.createSpaceAction.mockResolvedValue({ ok: true })
    await openMenu(PERSONAL)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Novo espaço' }))
    const dialog = await screen.findByRole('dialog', { name: 'Novo espaço' })
    expect(dialog).not.toHaveTextContent('Tipo')
    const icons = screen.getAllByRole('radio')
    expect(icons).toHaveLength(10)
    expect(screen.getByRole('radio', { name: 'Trabalho' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.type(screen.getByLabelText('Nome'), 'Freela')
    await userEvent.click(screen.getByRole('radio', { name: 'Freela' }))
    await userEvent.click(screen.getByRole('button', { name: 'Criar espaço' }))
    await waitFor(() =>
      expect(actions.createSpaceAction).toHaveBeenCalledWith({ name: 'Freela', icon: 'laptop' }),
    )
    expect(toast.success).toHaveBeenCalledWith('Espaço criado.')
  })

  describe('with many spaces', () => {
    const many = [
      PERSONAL,
      SHOP,
      ...['Casa', 'Família', 'Reserva', 'Viagem'].map((name, i) => ({
        ...SHOP,
        id: `00000000-0000-4000-8000-00000000001${i}`,
        name,
      })),
    ]
    const quickList = () =>
      screen.getAllByRole('menuitemradio').map((item) => item.textContent?.trim())

    it('lists a few and finds the others by name', async () => {
      actions.switchSpaceAction.mockResolvedValue({ ok: true })
      await openMenu(PERSONAL, many)
      expect(quickList()).toEqual(['Pessoal', 'Casa', 'Família'])
      await userEvent.click(screen.getByRole('menuitem', { name: /Todos os espaços/ }))
      const search = await screen.findByRole('searchbox', { name: 'Buscar espaço' })
      await userEvent.type(search, 'xyz')
      expect(screen.getByText('Nenhum espaço encontrado')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Limpar busca' }))
      await userEvent.type(search, 'viag')
      await userEvent.click(screen.getByRole('menuitemradio', { name: /Viagem/ }))
      await waitFor(() =>
        expect(actions.switchSpaceAction).toHaveBeenCalledWith(
          many.find((s) => s.name === 'Viagem')?.id,
        ),
      )
      // Remembered on this device for the next time.
      expect(window.localStorage.getItem('fluxi:recent-spaces')).not.toBeNull()
    })

    it('keeps the ones used here at hand, whatever the storage holds', async () => {
      const used = many.slice(3).map((s) => s.id)
      window.localStorage.setItem('fluxi:recent-spaces', JSON.stringify({ shown: used, used }))
      await openMenu(many[3] ?? PERSONAL, many)
      expect(quickList()).toEqual(['Família', 'Reserva', 'Viagem'])
    })

    it('follows a switch made in another tab', async () => {
      await openMenu(PERSONAL, many)
      const used = [PERSONAL, ...many.slice(4)].map((s) => s.id)
      act(() => {
        window.localStorage.setItem('fluxi:recent-spaces', JSON.stringify({ shown: used, used }))
        window.dispatchEvent(new StorageEvent('storage'))
      })
      expect(quickList()).toEqual(['Pessoal', 'Reserva', 'Viagem'])
    })

    it.each(['{', '[]'])('ignores a damaged list: %s', async (raw) => {
      window.localStorage.setItem('fluxi:recent-spaces', raw)
      await openMenu(PERSONAL, many)
      expect(quickList()).toEqual(['Pessoal', 'Casa', 'Família'])
    })

    it('still switches when the browser blocks the storage', async () => {
      actions.switchSpaceAction.mockResolvedValue({ ok: true })
      const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      await openMenu(PERSONAL, many)
      await userEvent.click(screen.getByRole('menuitemradio', { name: /Casa/ }))
      await waitFor(() => expect(actions.switchSpaceAction).toHaveBeenCalled())
      blocked.mockRestore()
    })

    it('searches the list of the settings too (phones)', async () => {
      actions.switchSpaceAction.mockResolvedValue({ ok: true })
      const onSwitched = vi.fn<() => void>()
      render(
        <SpaceSwitcherList
          spaces={{ current: PERSONAL, all: many }}
          onSwitched={onSwitched}
          onCreate={vi.fn<() => void>()}
        />,
      )
      const search = screen.getByRole('searchbox', { name: 'Buscar espaço' })
      await userEvent.type(search, 'xyz')
      expect(screen.getByText('Nenhum espaço encontrado')).toBeInTheDocument()
      await userEvent.clear(search)
      await userEvent.type(search, 'loj')
      expect(screen.queryByRole('button', { name: /Casa/ })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: /Loja/ }))
      await waitFor(() => expect(onSwitched).toHaveBeenCalledOnce())
    })
  })

  it('shows the account (avatar, name, e-mail) without spaces when they are unknown', async () => {
    render(
      <SidebarProvider>
        <SpaceAccountMenu
          account={{ name: 'Ana Souza', email: 'ana@example.test', avatarUrl: 'https://a/p.png' }}
          spaces={null}
        >
          <DropdownMenuItem>Sair</DropdownMenuItem>
        </SpaceAccountMenu>
      </SidebarProvider>,
    )
    const trigger = screen.getByRole('button', { name: 'Conta' })
    expect(trigger).toHaveTextContent('ContaAna Souza')
    await userEvent.click(trigger)
    const menu = await screen.findByRole('menu')
    expect(menu).toHaveTextContent('Ana Souzaana@example.test')
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Sair'])
  })
})
