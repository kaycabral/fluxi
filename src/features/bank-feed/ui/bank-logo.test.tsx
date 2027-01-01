import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BankLogo } from './bank-logo'

describe('BankLogo', () => {
  it('shows the logo of a known bank at once, and its initials if the file fails', () => {
    render(<BankLogo name="Nu Empresas" />)
    expect(screen.queryByText('NE')).not.toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Nu Empresas' })).toHaveAttribute(
      'data-bank-logo',
      'nubank',
    )
    fireEvent.error(screen.getByAltText(''))
    expect(screen.getByText('NE')).toBeInTheDocument()
  })

  it('falls back to initials in the institution color for an unknown bank', () => {
    render(<BankLogo name="Vale Alimentação" size="sm" />)
    expect(screen.getByRole('img', { name: 'Vale Alimentação' })).toHaveAttribute(
      'data-bank-logo',
      'initials',
    )
    expect(screen.getByText('VA')).toHaveClass('text-xs')
  })
})
