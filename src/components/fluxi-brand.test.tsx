import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { FluxiBrand } from './fluxi-brand'

describe('FluxiBrand', () => {
  it('links the icon and name home', () => {
    render(<FluxiBrand />)
    expect(screen.getByRole('link', { name: 'Fluxi' })).toHaveAttribute('href', '/')
  })
})
