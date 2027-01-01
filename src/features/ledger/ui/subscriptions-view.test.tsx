import { makeEntry } from '@/features/ledger/core/fixtures'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { LedgerShell } from './ledger-shell'
import { SubscriptionsView } from './subscriptions-view'
import { IDS, sampleData, sampleRefs } from './test-fixtures'
import { editingSheet } from './test-sheet'

vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  findSimilarAction: vi.fn(),
  categorizeEntriesAction: vi.fn(),
  loadRulesAction: vi.fn(),
  deleteRuleAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/rename', () => ({
  findSamePartyAction: vi.fn(),
  renameEntriesAction: vi.fn(),
  rememberPartyCategoryAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/undo', () => ({
  undoAction: vi.fn(),
  forgetUndoAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: vi.fn(),
  unmarkPaidAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({
  createEntryAction: vi.fn(),
  updateEntryAction: vi.fn(),
  deleteEntryAction: vi.fn(),
  changeDayAction: vi.fn(),
}))

const entries = [
  makeEntry({
    id: IDS.power,
    description: 'Streaming Azul',
    amountCents: -3990,
    day: 20,
    accountId: IDS.cc,
    startMonth: '2026-12',
    repeatSource: 'detected',
    subscription: true,
  }),
  makeEntry({
    id: IDS.once,
    description: 'Internet antiga',
    amountCents: -20000,
    day: 5,
    subscription: true,
    accountId: IDS.cc,
    startMonth: '2026-02',
    endMonth: '2026-06',
    repeatSource: 'marked',
  }),
]

function renderView(data = sampleData({ entries })) {
  return render(
    <LedgerShell refs={sampleRefs()}>
      <SubscriptionsView data={data} today="2026-12-15" />
    </LedgerShell>,
  )
}
const row = (name: string) => {
  const item = screen.getAllByRole('listitem').find((li) => li.textContent.includes(name))
  if (item === undefined) throw new Error(`no row ${name}`)
  return item
}

describe('SubscriptionsView', () => {
  it('shows the running ones with their weight, and the ones that are over', () => {
    renderView()
    expect(screen.getByText('Ativas')).toBeInTheDocument()
    expect(screen.getByText(/por mês/)).toHaveTextContent(/39,90 por mês/)
    expect(row('Streaming Azul')).toHaveTextContent(/Próxima em 20\/12.*Detectada/)
    expect(screen.getByText('Encerradas')).toBeInTheDocument()
    expect(row('Internet antiga')).toHaveTextContent(/De fev\/26 a jun\/26.*Marcada por você/)
  })

  it('says when one comes once a year', () => {
    const yearly = makeEntry({
      id: IDS.salary,
      description: 'Domínio',
      amountCents: -120000,
      day: 1,
      accountId: IDS.cc,
      recurrence: 'yearly',
      startMonth: '2027-03',
      subscription: true,
    })
    renderView(sampleData({ entries: [yearly] }))
    expect(row('Domínio')).toHaveTextContent(
      /Todo ano · Próxima em 01\/03\/27.*Cadastrada por você/,
    )
    expect(screen.getByText(/por mês/)).toHaveTextContent(/100,00 por mês/)
  })

  it('opens the entry, saying it was detected, with the switch on', async () => {
    renderView()
    await userEvent.click(screen.getByRole('button', { name: /Streaming Azul/ }))
    const sheet = await editingSheet()
    expect(within(sheet).getByText(/^O Fluxi viu que se repete todo mês/)).toBeInTheDocument()
    expect(within(sheet).getByRole('switch', { name: 'Assinatura' })).toBeChecked()
  })

  it('opens one that is over as a whole', async () => {
    const deleted = { entryId: IDS.once, month: '2026-02', amountCents: null, day: null }
    renderView(sampleData({ entries, overrides: [{ ...deleted, skipped: true, deleted: true }] }))
    await userEvent.click(screen.getByRole('button', { name: /Internet antiga/ }))
    const sheet = await editingSheet()
    expect(within(sheet).getByLabelText('Data')).toHaveValue('05/02/2026')
    expect(within(sheet).getByRole('switch', { name: 'Repete' })).not.toBeChecked()
    expect(within(sheet).getByText('Encerrada em jun/26.')).toBeInTheDocument()
  })

  it('starts a monthly one, and says how they get here when there is none', async () => {
    renderView(sampleData({ entries: [] }))
    expect(screen.getByText('Nenhuma assinatura ainda')).toBeInTheDocument()
    const [create] = screen.getAllByRole('button', { name: 'Nova assinatura' })
    await userEvent.click(create ?? document.body)
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByRole('switch', { name: 'Repete' })).toBeChecked()
    expect(within(sheet).getByText(/^Mensal no dia 15/)).toBeInTheDocument()
    expect(within(sheet).getByRole('switch', { name: 'Assinatura' })).toBeChecked()
  })
})
