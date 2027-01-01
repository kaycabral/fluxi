import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/** The transaction just opened: it opens to be read. */
export const readingSheet = () => screen.findByRole('dialog', { name: 'Transação' })

/** The transaction just opened, once "Editar" is on. */
export async function editingSheet(): Promise<HTMLElement> {
  await userEvent.click(within(await readingSheet()).getByRole('button', { name: 'Editar' }))
  return screen.findByRole('dialog', { name: 'Editar transação' })
}
