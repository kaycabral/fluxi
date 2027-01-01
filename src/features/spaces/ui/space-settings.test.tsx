import type { ActionResult } from '@/features/ledger/core/action-result'
import type { Space } from '@/features/spaces/core/space'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SpaceSettings } from './space-settings'

const updateSpaceAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
const archiveSpaceAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  updateSpaceAction: (i: unknown) => updateSpaceAction(i),
  archiveSpaceAction: (i: unknown) => archiveSpaceAction(i),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const PERSONAL: Space = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Pessoal',
  kind: 'personal',
  icon: 'user',
  archived: false,
}

afterEach(() => vi.resetAllMocks())

describe('SpaceSettings', () => {
  it('saves the space name and icon through updateSpaceAction', async () => {
    updateSpaceAction.mockResolvedValue({ ok: true })
    render(<SpaceSettings space={PERSONAL} />)
    const name = screen.getByLabelText('Nome')
    await userEvent.clear(name)
    await userEvent.type(name, 'Casa{Enter}')
    await waitFor(() =>
      expect(updateSpaceAction).toHaveBeenCalledWith({
        id: PERSONAL.id,
        name: 'Casa',
        icon: 'user',
      }),
    )
    const house = screen.getByRole('radio', { name: 'Casa' })
    await waitFor(() => expect(house).toBeEnabled())
    await userEvent.click(house)
    await waitFor(() =>
      expect(updateSpaceAction).toHaveBeenLastCalledWith({
        id: PERSONAL.id,
        name: 'Casa',
        icon: 'house',
      }),
    )
  })

  it('archives any space but the personal one, after confirming', async () => {
    const { rerender } = render(<SpaceSettings space={PERSONAL} />)
    expect(screen.queryByRole('button', { name: 'Arquivar' })).not.toBeInTheDocument()

    const shop: Space = { ...PERSONAL, id: 'shop', name: 'Loja', kind: 'business' }
    rerender(<SpaceSettings key="shop" space={shop} />)
    archiveSpaceAction.mockResolvedValueOnce({ ok: false, error: 'Espaço não encontrado.' })
    await userEvent.click(screen.getByRole('button', { name: 'Arquivar' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Arquivar “Loja”?' })
    const confirm = within(dialog).getByRole('button', { name: 'Arquivar' })
    await userEvent.click(confirm)
    await waitFor(() => expect(archiveSpaceAction).toHaveBeenCalledWith('shop'))
    // Refused: it stays open to try again.
    await waitFor(() => expect(confirm).toBeEnabled())
    archiveSpaceAction.mockResolvedValueOnce({ ok: true })
    await userEvent.click(confirm)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })
})
