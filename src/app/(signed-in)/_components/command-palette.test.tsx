import { useCommandShortcut } from '@cbrl/design'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CommandPalette } from './command-palette'

const push = vi.fn()
const openSettings = vi.fn<(section: string) => void>()
vi.mock('next/navigation', () => ({
  usePathname: () => '/painel',
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push }),
}))
vi.mock('@/features/ledger/ui/ledger-shell', () => ({ useLedgerUi: () => ({ openNew: vi.fn() }) }))
vi.mock('./settings-modal', () => ({
  openSettings: (section: string) => {
    openSettings(section)
  },
}))

function Harness() {
  const [open, setOpen] = useCommandShortcut()
  return <CommandPalette open={open} onOpenChange={setOpen} />
}

function renderPalette() {
  render(<Harness />)
}

describe('CommandPalette', () => {
  it('opens the settings', async () => {
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.click(await screen.findByRole('option', { name: /Configurações/ }))
    expect(openSettings).toHaveBeenCalledWith('conta')
    expect(screen.queryByRole('dialog', { name: 'Procurar' })).not.toBeInTheDocument()
  })

  it('goes to a page', async () => {
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.click(await screen.findByRole('option', { name: /Objetivos/ }))
    expect(push).toHaveBeenCalledWith('/objetivos')
  })
})
