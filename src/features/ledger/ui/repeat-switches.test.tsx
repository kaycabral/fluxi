import { makeEntry } from '@/features/ledger/core/fixtures'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RepeatSwitch } from './repeat-switches'

const MONTHLY = {
  recurrence: 'monthly' as const,
  repeatEvery: 1,
  monthBy: 'day' as const,
  endMonth: '',
}

describe('RepeatSwitch', () => {
  it.each([
    ['monthly', MONTHLY, /^Mensal no dia 12\. Próxima em 12\/01\/2027\.$/],
    ['yearly', { ...MONTHLY, recurrence: 'yearly' as const }, /^Anual em 12 de dezembro\./],
  ])('always reads "Repete", with the rule under it: %s', (_, value, rule) => {
    render(
      <RepeatSwitch
        id="repeat"
        date="2026-12-12"
        value={value}
        onChange={() => {}}
        context={{ today: '2026-12-15', series: null, ended: null }}
      />,
    )
    expect(screen.getByRole('switch', { name: 'Repete' })).toBeChecked()
    expect(screen.getByText(rule)).toBeInTheDocument()
  })

  it('tells the next date of the series a bank transaction belongs to', () => {
    // The bank charged on the 12th what is due on the 20th.
    const series = { ...makeEntry({ startMonth: '2026-10', day: 20 }), subscription: false }
    render(
      <RepeatSwitch
        id="repeat"
        date="2026-12-12"
        value={MONTHLY}
        onChange={() => {}}
        context={{ today: '2026-12-15', series, ended: null }}
      />,
    )
    expect(screen.getByText(/Próxima em 20\/12\/2026\./)).toBeInTheDocument()
  })
})
