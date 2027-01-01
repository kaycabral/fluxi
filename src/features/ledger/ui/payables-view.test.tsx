import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LedgerShell } from './ledger-shell'
import { PayablesView } from './payables-view'
import { IDS, sampleData, sampleDataWithBenefit, sampleRefs } from './test-fixtures'
import { readingSheet } from './test-sheet'

type Result = { ok: true } | { ok: false; error: string }
const markPaidAction = vi.fn<(input: unknown) => Promise<Result>>()
const unmarkPaidAction = vi.fn<(input: unknown) => Promise<Result>>()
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
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: (i: unknown) => markPaidAction(i),
  unmarkPaidAction: (i: unknown) => unmarkPaidAction(i),
}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({
  createEntryAction: vi.fn(),
  updateEntryAction: vi.fn(),
  deleteEntryAction: vi.fn(),
  changeDayAction: vi.fn(),
}))
const toastError = vi.fn<(m: string) => void>()
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: (m: string) => toastError(m) } }))

const WINDOW = { from: '2026-12', to: '2027-01' }

function renderPayables(data = sampleData()) {
  // refs.today is 2026-12-15.
  return render(
    <LedgerShell refs={sampleRefs()}>
      <PayablesView data={data} window={WINDOW} today="2026-12-15" />
    </LedgerShell>,
  )
}

function group(name: RegExp) {
  return screen.getByRole('list', { name })
}

beforeEach(() => {
  markPaidAction.mockResolvedValue({ ok: true })
  unmarkPaidAction.mockResolvedValue({ ok: true })
})
afterEach(() => vi.clearAllMocks())

describe('PayablesView', () => {
  it('groups the unpaid occurrences by urgency with totals per kind', () => {
    renderPayables()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Atrasadas (3)',
      'Próximos 7 dias (2)',
      'Resto do mês (1)',
      'Próximo mês (5)',
    ])
    // Its category beside the account, as in every list.
    expect(screen.getAllByText('Energia elétrica').length).toBeGreaterThan(0)
    const overdue = group(/Atrasadas/)
    expect(
      within(overdue)
        .getAllByText(/^\d\d\/12\/26$/)
        .map((date) => date.textContent),
    ).toEqual(['03/12/26', '05/12/26', '06/12/26'])
    expect(within(overdue).getByText('03/12/26')).toHaveClass('text-destructive')
    // Avulso 7000 out, the rest of November's salary (60%) in, a transfer of 400.
    expect(
      screen.getByText('Saídas R$ 7.000,00 · Entradas R$ 3.000,00 · Transferências R$ 400,00'),
    ).toBeInTheDocument()
    expect(
      within(overdue).getByRole('button', { name: 'Marcar como recebido: Salário (Saldo)' }),
    ).toBeInTheDocument()
  })

  it('marks one paid today with one click', async () => {
    renderPayables()
    await userEvent.click(screen.getByRole('button', { name: 'Marcar como pago: Avulso' }))
    await waitFor(() =>
      expect(markPaidAction).toHaveBeenCalledWith({
        entryId: IDS.once,
        month: '2026-12',
      }),
    )
  })

  it('marks one paid on another date and reports failures', async () => {
    markPaidAction.mockResolvedValueOnce({ ok: false, error: 'Falhou.' })
    renderPayables()
    await userEvent.click(within(group(/Próximos 7 dias/)).getByLabelText('Mais opções: Luz'))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Outra data/ }))
    // Regression: the picker used to close as soon as the menu returned focus.
    const picker = await screen.findByRole('dialog', { name: 'Pago em' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(picker).toBeInTheDocument()
    expect(screen.queryByRole('menu')).toBeNull()
    // Future days are disabled: paying records a past fact.
    expect(within(picker).getByRole('button', { name: /16 de dezembro/ })).toBeDisabled()
    await userEvent.click(within(picker).getByRole('button', { name: /14 de dezembro/ }))
    expect(screen.queryByRole('dialog', { name: 'Pago em' })).toBeNull()
    await waitFor(() =>
      expect(markPaidAction).toHaveBeenCalledWith({
        entryId: IDS.power,
        month: '2026-12',
        paidOn: '2026-12-14',
      }),
    )
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Falhou.'))
  })

  it('marks one paid yesterday or on its past due date from the menu', async () => {
    renderPayables()
    await userEvent.click(screen.getByLabelText('Mais opções: Avulso'))
    const items = (await screen.findAllByRole('menuitem')).map((i) => i.textContent)
    expect(items).toEqual(['Ontem14/12', 'Anteontem13/12', 'No vencimento03/12', ' Outra data…'])
    await userEvent.click(screen.getByRole('menuitem', { name: /Ontem/ }))
    await waitFor(() =>
      expect(markPaidAction).toHaveBeenCalledWith({
        entryId: IDS.once,
        month: '2026-12',
        paidOn: '2026-12-14',
      }),
    )
  })

  it('hides paid occurrences unless asked, then lets them be undone', async () => {
    renderPayables(
      sampleData({
        payments: [{ entryId: IDS.once, month: '2026-12', paidOn: '2026-12-02' }],
      }),
    )
    expect(screen.getByRole('heading', { name: 'Atrasadas (2)' })).toBeInTheDocument()
    expect(screen.queryByText('Pagos neste mês')).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Mostrar também os pagos deste mês'))
    const paid = group(/Pagos neste mês/)
    expect(within(paid).getByText(/em 02\/12\/26/)).toBeInTheDocument()
    await userEvent.click(within(paid).getByRole('button', { name: 'Desfazer: Avulso' }))
    await waitFor(() =>
      expect(unmarkPaidAction).toHaveBeenCalledWith({
        entryId: IDS.once,
        month: '2026-12',
      }),
    )
  })

  it('never offers to pay a bank entry', () => {
    const data = sampleData()
    renderPayables({
      ...data,
      entries: data.entries.map((e) => (e.id === IDS.once ? { ...e, fromBank: true } : e)),
    })
    expect(screen.queryByRole('button', { name: /Marcar como pago: Avulso/ })).toBeNull()
  })

  it('never lets a bank entry be unpaid', async () => {
    const data = sampleData({
      payments: [{ entryId: IDS.once, month: '2026-12', paidOn: '2026-12-03' }],
    })
    renderPayables({
      ...data,
      entries: data.entries.map((e) => (e.id === IDS.once ? { ...e, fromBank: true } : e)),
    })
    await userEvent.click(screen.getByLabelText('Mostrar também os pagos deste mês'))
    const paid = group(/Pagos neste mês/)
    expect(within(paid).getByText('Avulso')).toBeInTheDocument()
    expect(within(paid).queryByRole('button', { name: 'Desfazer: Avulso' })).toBeNull()
  })

  it('lists benefit-account occurrences like any other', () => {
    renderPayables(sampleDataWithBenefit())
    expect(screen.getAllByText('Mercado VA').length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('Incluir contas de benefício')).not.toBeInTheDocument()
  })

  it('opens an occurrence in the sheet', async () => {
    renderPayables()
    await userEvent.click(within(group(/Atrasadas/)).getByRole('button', { name: /^Avulso/ }))
    expect(await readingSheet()).toBeInTheDocument()
  })

  it('says when there is nothing to pay', () => {
    renderPayables(sampleData({ entries: [] }))
    expect(screen.getByText('Nada a pagar por enquanto')).toBeInTheDocument()
  })

  it('keeps what the bank has not shown yet ahead, with the day it was due', () => {
    renderPayables({
      ...sampleData(),
      feed: {
        connectedAccountIds: [IDS.cc],
        today: '2026-12-15',
        forecasts: {
          gone: [],
          waiting: [{ entryId: IDS.once, competence: '2026-12', month: '2026-12' }],
        },
      },
    })
    const next = group(/Próximos 7 dias/)
    expect(within(next).getByText('Avulso')).toBeInTheDocument()
    expect(within(next).getByText('03/12/26')).toBeInTheDocument()
    expect(next).not.toHaveTextContent(/aguardando/i)
    expect(within(group(/Atrasadas/)).queryByText('Avulso')).not.toBeInTheDocument()
  })
})
