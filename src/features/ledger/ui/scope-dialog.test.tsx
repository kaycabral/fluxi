import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ScopeDialog } from './scope-dialog'

describe('ScopeDialog', () => {
  it('offers every scope for an amount/day change', async () => {
    const onResolve = vi.fn()
    render(
      <ScopeDialog
        request={{ kind: 'edit', description: 'Luz em dez/26' }}
        onResolve={onResolve}
      />,
    )
    await userEvent.click(screen.getByRole('radio', { name: /Só este mês/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(onResolve).toHaveBeenCalledWith('one')
  })

  it('applies a delete to every month, or to this one and the next', async () => {
    const onResolve = vi.fn()
    render(<ScopeDialog request={{ kind: 'delete', description: 'Luz' }} onResolve={onResolve} />)
    await userEvent.click(screen.getByRole('radio', { name: /Todos/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    expect(onResolve).toHaveBeenLastCalledWith('all')
    await userEvent.click(screen.getByRole('radio', { name: /Este e os próximos/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    expect(onResolve).toHaveBeenLastCalledWith('future')
  })

  it('resolves nothing when dismissed', async () => {
    const onResolve = vi.fn()
    render(<ScopeDialog request={{ kind: 'delete', description: 'Luz' }} onResolve={onResolve} />)
    await userEvent.keyboard('{Escape}')
    expect(onResolve).toHaveBeenCalledWith(null)
  })
})
