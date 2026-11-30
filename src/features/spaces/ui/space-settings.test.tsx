import type { ActionResult } from '@/features/ledger/core/action-result'
import type { Space } from '@/features/spaces/core/space'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SpaceSettings } from './space-settings'

const updateSpaceAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  updateSpaceAction: (i: unknown) => updateSpaceAction(i),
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

afterEach(() => vi.resetAllMocks())

describe('SpaceSettings', () => {
  it('renames the space on Enter and keeps its icon', async () => {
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
    expect(toast.success).toHaveBeenCalledWith('Espaço atualizado.')
  })

  it('does not save an empty or unchanged name', () => {
    render(<SpaceSettings space={PERSONAL} />)
    const name = screen.getByLabelText('Nome')
    fireEvent.blur(name)
    fireEvent.change(name, { target: { value: '  ' } })
    fireEvent.blur(name)
    expect(updateSpaceAction).not.toHaveBeenCalled()
    expect(name).toHaveValue('Pessoal')
  })

  it('saves a new icon as soon as it is picked and reports a refusal', async () => {
    updateSpaceAction.mockResolvedValue({ ok: false, error: 'Espaço não encontrado.' })
    render(<SpaceSettings space={PERSONAL} />)
    expect(screen.getByRole('radio', { name: 'Pessoa' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('radio', { name: 'Casa' }))
    await waitFor(() =>
      expect(updateSpaceAction).toHaveBeenCalledWith({
        id: PERSONAL.id,
        name: 'Pessoal',
        icon: 'house',
      }),
    )
    expect(toast.error).toHaveBeenCalledWith('Espaço não encontrado.')
  })
})
