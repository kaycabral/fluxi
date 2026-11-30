import type { ActionResult } from '@/features/ledger/core/action-result'
import type { Space } from '@/features/spaces/core/space'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SpaceSettings } from './space-settings'

const updateSpaceAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  updateSpaceAction: (i: unknown) => updateSpaceAction(i),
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
})
