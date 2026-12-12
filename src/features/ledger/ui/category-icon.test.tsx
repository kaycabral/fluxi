import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CategoryIcon } from './category-icon'

const categories = [
  { id: 'a', groupName: 'Mercado', emoji: '🛒' },
  { id: 'b', groupName: 'Livre', emoji: null },
]

describe('CategoryIcon', () => {
  it('shows the main category emoji, its initial without one, a dashed mark without category', () => {
    render(
      <>
        <CategoryIcon categoryId="a" categories={categories} />
        <CategoryIcon categoryId="b" categories={categories} />
        <CategoryIcon categoryId={null} categories={categories} />
      </>,
    )
    expect(screen.getByRole('img', { name: 'Mercado' })).toHaveTextContent('🛒')
    expect(screen.getByRole('img', { name: 'Livre' })).toHaveTextContent('L')
    expect(screen.getByRole('img', { name: 'Sem categoria' })).toBeInTheDocument()
  })
})
