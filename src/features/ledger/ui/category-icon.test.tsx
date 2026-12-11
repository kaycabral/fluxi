import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryEmojiPicker, CategoryIcon } from './category-icon'

const setEmoji = vi.fn<(input: unknown) => Promise<{ ok: boolean; error?: string }>>()
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  setCategoryEmojiAction: (input: unknown) => setEmoji(input),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

const categories = [
  { id: 'a', groupName: 'Mercado', emoji: '🛒' },
  { id: 'b', groupName: 'Livre', emoji: null },
]

beforeEach(() => {
  setEmoji.mockReset()
  setEmoji.mockResolvedValue({ ok: true })
})

describe('CategoryIcon', () => {
  it('shows the main category emoji, a tag without one, a dashed mark without category', () => {
    render(
      <>
        <CategoryIcon categoryId="a" categories={categories} />
        <CategoryIcon categoryId="b" categories={categories} />
        <CategoryIcon categoryId={null} categories={categories} />
      </>,
    )
    expect(screen.getByRole('img', { name: 'Mercado' })).toHaveTextContent('🛒')
    expect(screen.getByRole('img', { name: 'Livre' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Sem categoria' })).toBeInTheDocument()
  })
})

describe('CategoryEmojiPicker', () => {
  it('picks a suggestion, types another one and removes it', async () => {
    const user = userEvent.setup()
    render(<CategoryEmojiPicker groupName="Mercado" categories={categories} />)
    await user.click(screen.getByRole('button', { name: 'Emoji de Mercado' }))
    await user.click(screen.getByRole('button', { name: '🍔' }))
    expect(setEmoji).toHaveBeenLastCalledWith({ groupName: 'Mercado', emoji: '🍔' })

    await user.click(screen.getByRole('button', { name: 'Emoji de Mercado' }))
    const use = screen.getByRole('button', { name: 'Usar' })
    await user.type(screen.getByRole('textbox', { name: 'Outro emoji' }), 'ab')
    expect(use).toBeDisabled()
    await user.clear(screen.getByRole('textbox', { name: 'Outro emoji' }))
    await user.type(screen.getByRole('textbox', { name: 'Outro emoji' }), '🥖')
    await user.click(use)
    expect(setEmoji).toHaveBeenLastCalledWith({ groupName: 'Mercado', emoji: '🥖' })

    await user.click(screen.getByRole('button', { name: 'Emoji de Mercado' }))
    await user.click(screen.getByRole('button', { name: 'Remover emoji' }))
    expect(setEmoji).toHaveBeenLastCalledWith({ groupName: 'Mercado', emoji: null })
  })

  it('reports a refusal and offers no removal without an emoji', async () => {
    setEmoji.mockResolvedValue({ ok: false, error: 'Sessão expirada.' })
    const user = userEvent.setup()
    render(<CategoryEmojiPicker groupName="Livre" categories={categories} />)
    await user.click(screen.getByRole('button', { name: 'Emoji de Livre' }))
    expect(screen.queryByRole('button', { name: 'Remover emoji' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '💡' }))
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Sessão expirada.'))
  })
})
