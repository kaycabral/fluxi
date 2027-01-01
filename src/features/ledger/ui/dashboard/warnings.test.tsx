import { makeEntry } from '@/features/ledger/core/fixtures'
import { projectWindow } from '@/features/ledger/core/view'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { IDS, sampleData } from '../test-fixtures'
import { Warnings } from './warnings'

const TODAY = '2026-12-15'
const TIGHT = { accountId: IDS.card, limitCents: 100_000, availableCents: 10_000 }

/** One expense on the Nubank account, which has R$ 200,00. */
function spending(amountCents: number, startMonth = '2027-01', day = 5) {
  const data = sampleData({
    accounts: sampleData().accounts.filter((a) => a.id !== IDS.cc),
    entries: [makeEntry({ id: IDS.once, accountId: IDS.nucc, amountCents, startMonth, day })],
    overrides: [],
  })
  return { data, results: projectWindow(data, '2026-12', '2027-01'), today: TODAY }
}

describe('Warnings', () => {
  it('says nothing when all is well', () => {
    render(<Warnings {...spending(-100)} cards={[]} />)
    expect(screen.queryByRole('group', { name: 'Avisos' })).toBeNull()
  })

  it('says which account runs out, when and by how much', () => {
    render(<Warnings {...spending(-50_000)} cards={[]} />)
    expect(screen.getByRole('group', { name: 'Avisos' })).toHaveTextContent(
      /fica negativa em 05\/01\/27: faltam R\$\s300,00/,
    )
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      expect.stringContaining('data=2027-01-05'),
    )
  })

  it('says it is today, and a card near its limit', () => {
    render(<Warnings {...spending(-50_000, '2026-12', 15)} cards={[TIGHT]} />)
    const warnings = screen.getByRole('group', { name: 'Avisos' })
    expect(warnings).toHaveTextContent(/fica negativa hoje/)
    expect(warnings).toHaveTextContent(/90% do limite usado: restam R\$\s100,00/)
  })
})
