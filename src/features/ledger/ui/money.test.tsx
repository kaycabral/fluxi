import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { HideValuesProvider, Money, useHideValuesPreference } from './money'

function Preference() {
  const [hidden, setHidden] = useHideValuesPreference()
  return (
    <button type="button" onClick={() => setHidden(!hidden)}>
      {hidden ? 'oculto' : 'visível'}
    </button>
  )
}

afterEach(() => window.localStorage.clear())

describe('Money', () => {
  it('masks signed and plain amounts, without the sign color', () => {
    render(
      <HideValuesProvider hidden>
        <Money cents={-1234} signed tone />
        <Money cents={500} />
      </HideValuesProvider>,
    )
    const masked = screen.getAllByText('R$ ••••')
    expect(masked).toHaveLength(2)
    expect(masked[0]).not.toHaveClass('text-destructive')
  })

  it('goes red for a balance below zero only: money in is never green', () => {
    render(
      <>
        <Money cents={-100} tone />
        <Money cents={200} tone />
        <Money cents={-300} signed />
      </>,
    )
    expect(screen.getByText('-R$ 1,00')).toHaveClass('text-destructive')
    expect(screen.getByText('R$ 2,00')).not.toHaveClass('text-positive')
    expect(screen.getByText('-R$ 3,00')).not.toHaveClass('text-destructive')
  })

  it('shows signed amounts when not hidden', () => {
    render(<Money cents={1234} signed />)
    expect(screen.getByText('+R$ 12,34')).toBeInTheDocument()
  })
})

describe('useHideValuesPreference', () => {
  it('starts visible on the server', () => {
    expect(renderToString(<Preference />)).toContain('visível')
  })

  it('follows a change made in another tab', async () => {
    render(<Preference />)
    expect(screen.getByRole('button')).toHaveTextContent('visível')
    act(() => {
      window.localStorage.setItem('fluxi:hide-values', '1')
      window.dispatchEvent(new StorageEvent('storage'))
    })
    expect(screen.getByRole('button')).toHaveTextContent('oculto')
    await userEvent.click(screen.getByRole('button'))
    expect(screen.getByRole('button')).toHaveTextContent('visível')
    expect(window.localStorage.getItem('fluxi:hide-values')).toBeNull()
  })
})
