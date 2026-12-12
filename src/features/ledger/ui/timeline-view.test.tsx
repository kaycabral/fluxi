import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LedgerShell } from './ledger-shell'
import { IDS, sampleData, sampleDataWithBenefit, sampleRefs } from './test-fixtures'
import { TimelineView } from './timeline-view'

type Result = { ok: true } | { ok: false; error: string }
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  findSimilarAction: vi.fn(() =>
    Promise.resolve({ ok: true, data: { reference: null, candidates: [] } }),
  ),
  categorizeEntriesAction: vi.fn(() => Promise.resolve({ ok: true })),
  loadRulesAction: vi.fn(() => Promise.resolve({ ok: true, data: [] })),
  deleteRuleAction: vi.fn(() => Promise.resolve({ ok: true })),
}))
vi.mock('@/features/ledger/adapters/actions/rename', () => ({
  findSamePartyAction: vi.fn(() => Promise.resolve({ ok: false, error: 'n/a' })),
  renameEntriesAction: vi.fn(),
  rememberPartyCategoryAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/undo', () => ({
  undoAction: vi.fn(),
  forgetUndoAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({
  createEntryAction: vi.fn(),
  updateEntryAction: vi.fn(),
  deleteEntryAction: vi.fn(),
  changeDayAction: vi.fn(),
}))
const markPaidAction = vi.fn<(input: unknown) => Promise<Result>>()
const unmarkPaidAction = vi.fn<(input: unknown) => Promise<Result>>()
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: (i: unknown) => markPaidAction(i),
  unmarkPaidAction: (i: unknown) => unmarkPaidAction(i),
}))
const toastError = vi.fn<(m: string) => void>()
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: (m: string) => toastError(m) } }))

const WINDOW = { from: '2026-09', to: '2027-03' }

function renderTimeline(data = sampleData(), today = '2026-12') {
  return render(
    <LedgerShell refs={sampleRefs()}>
      <TimelineView data={data} window={WINDOW} today={today} />
    </LedgerShell>,
  )
}

function rowOf(label: string) {
  return screen.getByRole('row', { name: new RegExp(`^${label}`) })
}

/** The day-by-day row of an occurrence. */
function dayRow(description: string) {
  const list = screen.getByRole('list', { name: /dia a dia/ })
  const row = within(list)
    .getAllByRole('listitem')
    .find((item) => within(item).queryByText(description) !== null)
  if (row === undefined) throw new Error(`no row for ${description}`)
  return row
}

beforeEach(() => {
  markPaidAction.mockResolvedValue({ ok: true })
  unmarkPaidAction.mockResolvedValue({ ok: true })
})
afterEach(() => vi.clearAllMocks())

describe('TimelineView', () => {
  it('shows totals and balances accumulated over every month', () => {
    renderTimeline()
    expect(screen.getByRole('heading', { name: 'Mês a mês' })).toBeInTheDocument()
    const balances = within(rowOf('Saldo total')).getAllByRole('cell')
    // dez/26: 1200 on Dec 1st + 5000 salary (rest of nov + advance) − 260 − 7000 − 2500 = −3560
    expect(balances[4]).toHaveTextContent('-3.560,00')
    expect(screen.getByText(/soma todas as transações desde a primeira/)).toBeInTheDocument()
  })

  it('expands a bank into its active accounts', async () => {
    renderTimeline()
    expect(screen.queryByText('Cartão')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar contas de BTG' }))
    expect(screen.getByText('Cartão')).toBeInTheDocument()
    expect(screen.queryByText('Antiga')).not.toBeInTheDocument()
  })

  it('opens the day by day of the selected month', async () => {
    renderTimeline()
    expect(screen.getByRole('heading', { name: 'dez/26 dia a dia' })).toBeInTheDocument()
    expect(screen.getByText(/^-R\$\s5\.800,00$/)).toBeInTheDocument()
    expect(screen.getByText('no dia 3')).toBeInTheDocument()
    expect(screen.getByText(/O saldo fica negativo no dia 3\./)).toBeInTheDocument()
    expect(screen.getByText('1/12')).toBeInTheDocument()
    expect(screen.getByText(/· transferência$/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'out/26' }))
    expect(screen.getByRole('heading', { name: 'out/26 dia a dia' })).toBeInTheDocument()
  })

  it('counts benefit accounts in the totals, the banks and the day by day', () => {
    renderTimeline(sampleDataWithBenefit())
    const cells = (label: string) =>
      within(rowOf(label))
        .getAllByRole('cell')
        .map((c) => c.textContent)
    // dez/26: the benefit adds 300 + 800 − 200 = 900 to the total and 800 to the income.
    expect(cells('Saldo total')[4]).toBe('-2.660,00')
    expect(cells('Entradas')[4]).toBe('5.800,00')
    expect(screen.getByRole('button', { name: 'Mostrar contas de Flash' })).toBeInTheDocument()
    expect(screen.queryByRole('rowgroup', { name: 'Benefícios' })).not.toBeInTheDocument()
    expect(screen.getByText('Mercado VA')).toBeInTheDocument()
  })

  it('filters the day by day by account', async () => {
    renderTimeline()
    await userEvent.click(screen.getByLabelText('Conta'))
    await userEvent.click(await screen.findByRole('option', { name: 'Nubank · Conta Nu' }))
    expect(screen.getAllByText(/^R\$\s200,00$/).length).toBeGreaterThan(0)
    expect(screen.queryByText('Avulso')).not.toBeInTheDocument()
  })

  it('opens an occurrence in the sheet and a new entry for the month', async () => {
    renderTimeline()
    await userEvent.click(screen.getByRole('button', { name: /Buffet/ }))
    expect(await screen.findByRole('dialog', { name: 'Editar transação' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'Nova transação' }))
    expect(await screen.findByLabelText('Data')).toHaveValue('15/12/2026')
  })

  it('opens an occurrence from the keyboard', async () => {
    renderTimeline()
    screen.getByRole('button', { name: /Buffet/ }).focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('dialog', { name: 'Editar transação' })).toBeInTheDocument()
  })
  it('shows a bank entry as paid by the bank, with its day fixed', () => {
    const data = sampleData()
    renderTimeline({
      ...data,
      entries: data.entries.map((e) => (e.id === IDS.once ? { ...e, fromBank: true } : e)),
    })
    expect(dayRow('Avulso')).toHaveTextContent('Pago · banco')
  })

  it('asks for a bank and account first', () => {
    renderTimeline(sampleData({ accounts: [] }))
    expect(screen.getByText('Cadastre seu primeiro banco e conta')).toBeInTheDocument()
  })

  it('shows an empty month', () => {
    renderTimeline(sampleData({ entries: [], parts: [] }))
    expect(screen.getByText('Nenhuma transação neste mês.')).toBeInTheDocument()
  })

  it('marks occurrences paid/received in the day by day and flags the overdue ones', async () => {
    // refs.today is 2026-12-15: Avulso (day 3) is overdue, Buffet (day 25) is not.
    renderTimeline()
    expect(within(dayRow('Avulso')).getByText('Atrasada')).toBeInTheDocument()
    expect(within(dayRow('Buffet')).queryByText('Atrasada')).toBeNull()

    await userEvent.click(screen.getByRole('checkbox', { name: 'Pago: Avulso' }))
    await waitFor(() =>
      expect(markPaidAction).toHaveBeenCalledWith({
        entryId: IDS.once,
        month: '2026-12',
        partId: null,
      }),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Keys on the checkbox stay there too: Enter never opens the row's editor.
    screen.getByRole('checkbox', { name: 'Pago: Avulso' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('checkbox', { name: 'Recebido: Salário (Saldo)' }))
    await waitFor(() => expect(markPaidAction).toHaveBeenCalledTimes(2))
    expect(markPaidAction).toHaveBeenLastCalledWith({
      entryId: IDS.salary,
      month: '2026-11',
      partId: `${IDS.salary}-b`,
    })
  })

  it('shows paid occurrences checked and unmarks them', async () => {
    renderTimeline(
      sampleData({
        payments: [{ entryId: IDS.once, month: '2026-12', partId: null, paidOn: '2026-12-03' }],
      }),
    )
    const box = screen.getByRole('checkbox', { name: 'Pago: Avulso' })
    expect(box).toBeChecked()
    expect(within(dayRow('Avulso')).queryByText('Atrasada')).toBeNull()
    unmarkPaidAction.mockResolvedValueOnce({ ok: false, error: 'Falhou.' })
    await userEvent.click(box)
    await waitFor(() =>
      expect(unmarkPaidAction).toHaveBeenCalledWith({
        entryId: IDS.once,
        month: '2026-12',
        partId: null,
      }),
    )
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Falhou.'))
  })
})
