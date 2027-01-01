import type { Assets } from '@/features/assets/core/assets'
import { makeInvestment, makeLoan, makeMove } from '@/features/assets/core/fixtures'
import type { Goal } from '@/features/goals/core/goals'
import type { ActionResult } from '@/features/ledger/core/action-result'
import { makeEntry } from '@/features/ledger/core/fixtures'
import { IDS, sampleData } from '@/features/ledger/ui/test-fixtures'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AssetsView } from './assets-view'

const setInvestmentGoalAction = vi.fn<(input: unknown) => Promise<ActionResult>>()
vi.mock('@/features/assets/adapters/actions/assets', () => ({
  setInvestmentGoalAction: (input: unknown) => setInvestmentGoalAction(input),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const GOAL: Goal = {
  id: '00000000-0000-4000-8000-00000000f001',
  name: 'Reserva',
  kind: 'emergency',
  budgetGroup: 'investment',
  targetCents: null,
  targetMonth: null,
  monthlyCents: null,
  initialCents: 0,
  withdrawalBps: 400,
  accountId: null,
  startMonth: '2026-12',
  sort: 0,
}
const REDEEMED = makeInvestment({
  id: 'redeemed',
  name: 'CDB antigo',
  balanceCents: 0,
  profitCents: 3_000,
})
const ASSETS: Assets = {
  investments: [makeInvestment(), REDEEMED],
  loans: [
    makeLoan({ installmentsOverdue: 2 }),
    makeLoan({ id: 'payroll', name: 'Folha', payroll: true, settled: true, remainingCents: 0 }),
  ],
  cards: [{ accountId: IDS.card, limitCents: 100_000, availableCents: 15_000 }],
}

const bill = makeEntry({
  id: IDS.transfer,
  kind: 'transfer',
  description: 'Fatura',
  amountCents: -45_678,
  accountId: IDS.cc,
  toAccountId: IDS.card,
  startMonth: '2027-01',
  day: 5,
  repeatSource: 'bill',
})

const renderView = (assets: Assets = ASSETS, data = sampleData({ entries: [bill] })) =>
  render(<AssetsView data={data} assets={assets} goals={[GOAL]} today="2026-12-15" />)

const row = (name: string) => {
  const item = screen.getAllByRole('listitem').find((li) => li.textContent.includes(name))
  if (item === undefined) throw new Error(`no row ${name}`)
  return item
}

beforeEach(() => {
  setInvestmentGoalAction.mockReset().mockResolvedValue({ ok: true })
})

describe('AssetsView', () => {
  it('sums what is owned less what is owed', () => {
    renderView()
    const summary = screen.getByRole('region', { name: 'Resumo' })
    // R$ -220,00 + R$ 200,00 in accounts, R$ 1.050,00 invested, R$ 6.000,00 owed.
    expect(summary).toHaveTextContent(/Patrimônio.*4\.970,00/)
    expect(summary).toHaveTextContent(/Investimentos.*1\.050,00/)
    expect(summary).toHaveTextContent(/Dívidas.*-R\$.6\.000,00/)
  })

  it('shows the limit of the card beside its next bill', () => {
    renderView()
    expect(row('Cartão')).toHaveTextContent(/Próxima fatura: .*456,78 em 05\/01\/27/)
    expect(row('Cartão')).toHaveTextContent(/85% do limite usado, .*150,00 livres/)
  })

  it('says what it does not know of a card', () => {
    renderView({ ...ASSETS, cards: [] }, sampleData({ entries: [] }))
    expect(row('Cartão')).toHaveTextContent('Sem fatura prevista')
  })

  it('tells the yield of each investment, the redeemed apart', () => {
    renderView()
    expect(row('CDB Exemplo')).toHaveTextContent(/100% do CDI · Vence em 20\/01\/27/)
    expect(row('CDB Exemplo')).toHaveTextContent(/Rendeu 5% \(10,2% ao ano\)/)
    expect(screen.getByText('Investimentos resgatados')).toBeInTheDocument()
    expect(row('CDB antigo')).toHaveTextContent(/De 15\/06 a 15\/12.*30,00/)
  })

  it('stays quiet about what the bank did not send', () => {
    const bare = { ratePercent: null, dueOn: null, investedCents: 0, firstOn: null }
    renderView({
      investments: [
        makeInvestment({ id: 'bare', name: 'Fundo', ...bare }),
        makeInvestment({ id: 'gone', name: 'Fundo antigo', balanceCents: 0, ...bare }),
        makeInvestment({ id: 'new', name: 'Fundo novo', firstOn: '2026-12-10' }),
      ],
      loans: [
        makeLoan({
          installmentsTotal: null,
          yearlyCost: null,
          paidCents: null,
          installmentCents: null,
          endsOn: null,
        }),
      ],
      cards: [],
    })
    expect(row('Fundo')).not.toHaveTextContent(/Rendeu|CDI|Vence/)
    expect(row('Fundo antigo')).not.toHaveTextContent(/De /)
    expect(row('Fundo novo')).toHaveTextContent(/Rendeu 5%(?! \()/)
    expect(row('Crédito pessoal')).not.toHaveTextContent(/parcelas|Custo|já pago|faltam/)
  })

  it('shows a card with room to spare, and a loan with no end in sight', () => {
    const cards = [{ accountId: IDS.card, limitCents: 100_000, availableCents: 60_000 }]
    const { unmount } = renderView(
      { investments: [], loans: [makeLoan({ installmentCents: null, endsOn: null })], cards },
      sampleData({ entries: [] }),
    )
    expect(row('Cartão')).toHaveTextContent(/40% do limite usado/)
    expect(row('Cartão')).not.toHaveTextContent(/fatura/)
    expect(row('Crédito pessoal')).toHaveTextContent(/6 de 24 parcelas pagas(?!,| ·)/)
    unmount()
    // A bill, and no limit told.
    renderView({ investments: [], loans: [], cards: [] })
    expect(row('Cartão')).toHaveTextContent(/Próxima fatura/)
    expect(row('Cartão')).not.toHaveTextContent(/limite/)
  })

  it('shows how far each loan is', () => {
    renderView()
    expect(row('Crédito pessoal')).toHaveTextContent(/Custo de 45% ao ano/)
    expect(row('Crédito pessoal')).toHaveTextContent(
      /6 de 24 parcelas pagas, de .*500,00 · termina em jun\/28/,
    )
    expect(row('Crédito pessoal')).toHaveTextContent('Em atraso no banco: 2')
    expect(row('Crédito pessoal')).toHaveTextContent(
      /Contratado R\$\s10\.000,00 · já pago R\$\s3\.000,00.*faltam R\$\s7\.000,00.*dívida hoje/,
    )
    expect(row('Folha')).toHaveTextContent('Descontado em folha')
    expect(screen.getByText('Empréstimos quitados')).toBeInTheDocument()
  })

  it('compares nothing without what was borrowed', () => {
    renderView({ investments: [], loans: [makeLoan({ contractCents: 0 })], cards: [] })
    expect(row('Crédito pessoal')).not.toHaveTextContent(/Contratado|já pago/)
  })

  it('links an investment to a goal', async () => {
    renderView()
    await userEvent.click(screen.getByRole('button', { name: /CDB Exemplo/ }))
    const dialog = await screen.findByRole('dialog', { name: 'CDB Exemplo' })
    expect(dialog).toHaveTextContent(/Investido.*1\.000,00/)
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Objetivo' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Reserva' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    expect(setInvestmentGoalAction).toHaveBeenCalledWith({
      investmentId: makeInvestment().id,
      goalId: GOAL.id,
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('tells what went in and out, and where it is in the account', async () => {
    const [first, last] = ['2026-06-15', '2026-12-10']
    const via = (date: string, amountCents: number) => ({ date, accountId: IDS.cc, amountCents })
    const moves = [
      makeMove({
        id: 'out',
        date: last,
        redeemed: true,
        grossCents: 103_000,
        netCents: 102_400,
        transaction: via(last, 302_400),
      }),
      makeMove({ id: 'in', date: first, transaction: via(first, 100_000) }),
      makeMove({ id: 'lost', date: '2026-06-01', grossCents: 5_000, netCents: 5_000 }),
    ]
    renderView({ ...ASSETS, investments: [makeInvestment({ moves })] })
    await userEvent.click(screen.getByRole('button', { name: /CDB Exemplo/ }))
    const history = await screen.findByRole('region', { name: 'Aplicações e resgates' })
    const [redeemed, applied, lost] = within(history).getAllByRole('listitem')
    expect(redeemed).toHaveTextContent(/Resgate em 10\/12.*1\.024,00/)
    expect(redeemed).toHaveTextContent(/Já sem .*6,00 de imposto/)
    expect(redeemed).toHaveTextContent(/somado a outros do dia: .*3\.024,00/)
    expect(applied).toHaveTextContent(/^Aplicação em 15\/06R\$ 1\.000,00$/)
    // Nothing found on the account: it is told, with nowhere to go.
    expect(lost).toHaveTextContent('Aplicação em 01/06')
    const links = within(history).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      [last, first].map((d) => `/transacoes?modo=programacao&data=${d}&conta=${IDS.cc}`),
    )
    links[0]?.addEventListener('click', (e) => e.preventDefault())
    await userEvent.click(within(history).getByRole('link', { name: /Resgate/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('unlinks it, and closes without saving', async () => {
    renderView({ ...ASSETS, investments: [makeInvestment({ goalId: GOAL.id })] })
    expect(row('CDB Exemplo')).toHaveTextContent('Reserva')
    await userEvent.click(screen.getByRole('button', { name: /CDB Exemplo/ }))
    await userEvent.click(await screen.findByRole('combobox', { name: 'Objetivo' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Nenhum' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(setInvestmentGoalAction).toHaveBeenCalledWith({
      investmentId: makeInvestment().id,
      goalId: null,
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: /CDB Exemplo/ }))
    await screen.findByRole('dialog')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
