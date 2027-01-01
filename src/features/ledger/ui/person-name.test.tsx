import type { ActionResult } from '@/features/ledger/core/action-result'
import { makeEntry } from '@/features/ledger/core/fixtures'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PersonName } from './person-name'

const namePersonAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
vi.mock('@/features/ledger/adapters/actions/rename', () => ({
  namePersonAction: (input: unknown) => namePersonAction(input),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const PIX = makeEntry({
  description: 'Pix enviado',
  amountCents: -5000,
  fromBank: true,
  counterpartyDocument: '123.456.789-09',
})
const onSubmit = vi.fn()
const renderField = (entry = PIX) =>
  render(
    <form onSubmit={onSubmit}>
      <ul>
        <PersonName entry={entry} />
      </ul>
    </form>,
  )

beforeEach(() => {
  namePersonAction.mockReset().mockResolvedValue({ ok: true })
  onSubmit.mockReset()
})

describe('PersonName', () => {
  it('names the person of a CPF, without saving the form', async () => {
    renderField()
    expect(screen.getByText('CPF 123.456.789-09')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dar nome' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome da pessoa' }), ' Maria {Enter}')
    expect(namePersonAction).toHaveBeenCalledWith({ entryId: PIX.id, name: 'Maria' })
    expect(await screen.findByText('Maria · CPF 123.456.789-09')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('edits a name, back to the bank’s when emptied', async () => {
    renderField({ ...PIX, counterpartyName: 'Maria' })
    await userEvent.click(screen.getByRole('button', { name: 'Editar nome' }))
    await userEvent.clear(screen.getByRole('textbox', { name: 'Nome da pessoa' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar nome' }))
    expect(namePersonAction).toHaveBeenCalledWith({ entryId: PIX.id, name: '' })
    expect(await screen.findByText('CPF 123.456.789-09')).toBeInTheDocument()
  })

  it('gives up without writing', async () => {
    renderField()
    await userEvent.click(screen.getByRole('button', { name: 'Dar nome' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('button', { name: 'Dar nome' })).toBeInTheDocument()
    expect(namePersonAction).not.toHaveBeenCalled()
  })
})
