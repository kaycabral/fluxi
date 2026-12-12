import { sampleData } from '@/features/ledger/ui/test-fixtures'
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
const openEdit = vi.fn<(target: { entry: { description: string } }) => void>()
vi.mock('@/features/ledger/ui/ledger-shell', () => ({
  useLedgerUi: () => ({ openNew: vi.fn(), openEdit }),
}))
const searchLedgerAction = vi.fn<() => Promise<unknown>>()
vi.mock('@/features/ledger/adapters/actions/search', () => ({
  searchLedgerAction: () => searchLedgerAction(),
}))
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
  it('lists matching transactions right there and opens one', async () => {
    searchLedgerAction.mockResolvedValue({
      ok: true,
      data: { data: sampleData(), today: '2026-12-15' },
    })
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.type(await screen.findByRole('combobox'), 'salario')
    const hit = (await screen.findAllByRole('option', { name: /Salário/ }))[0]!
    expect(screen.getByRole('option', { name: /Ver todas com “salario”/ })).toBeInTheDocument()
    await userEvent.click(hit)
    expect(openEdit.mock.lastCall?.[0].entry.description).toBe('Salário')
    expect(screen.queryByRole('dialog', { name: 'Procurar' })).not.toBeInTheDocument()
  })

  it('searches the transactions for the typed text, accents and all', async () => {
    searchLedgerAction.mockResolvedValue({ ok: false, error: 'x' })
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.type(await screen.findByRole('combobox'), 'padaria são')
    await userEvent.keyboard('{Enter}')
    expect(push).toHaveBeenCalledWith('/transacoes?q=padaria+s%C3%A3o')
    expect(screen.queryByRole('dialog', { name: 'Procurar' })).not.toBeInTheDocument()
  })

  it('opens the settings', async () => {
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.click(await screen.findByRole('option', { name: /Configurações/ }))
    expect(openSettings).toHaveBeenCalledWith('conta')
    expect(screen.queryByRole('dialog', { name: 'Procurar' })).not.toBeInTheDocument()
  })

  it('lists no transaction when none matches, keeping the way to "Transações"', async () => {
    searchLedgerAction.mockResolvedValue({
      ok: true,
      data: { data: sampleData(), today: '2026-12-15' },
    })
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.type(await screen.findByRole('combobox'), 'zzz')
    expect(await screen.findByRole('option', { name: /Ver todas com “zzz”/ })).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.queryByText('Digite para procurar.')).not.toBeInTheDocument()
    // Closing before the ledger arrives drops it.
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Procurar' })).not.toBeInTheDocument()
  })

  it('starts a new transaction', async () => {
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.click(await screen.findByRole('option', { name: /Nova transação/ }))
    expect(screen.queryByRole('dialog', { name: 'Procurar' })).not.toBeInTheDocument()
  })

  it('goes to a page', async () => {
    renderPalette()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.click(await screen.findByRole('option', { name: /Objetivos/ }))
    expect(push).toHaveBeenCalledWith('/objetivos')
  })
})
