import type { Investment, InvestmentMove, Loan } from './assets'

/** Made-up investments and loans for tests. */

export const makeInvestment = (patch: Partial<Investment> = {}): Investment => ({
  id: '00000000-0000-4000-8000-0000000000d1',
  name: 'CDB Exemplo',
  institution: 'Banco Exemplo',
  ratePercent: 100,
  rateType: 'CDI',
  balanceCents: 105_000,
  investedCents: 100_000,
  profitCents: 5_000,
  averageCents: 100_000,
  firstOn: '2026-06-15',
  lastOn: '2026-12-15',
  dueOn: '2027-01-20',
  liquidOn: null,
  goalId: null,
  moves: [],
  ...patch,
})

export const makeMove = (patch: Partial<InvestmentMove> = {}): InvestmentMove => ({
  id: '00000000-0000-4000-8000-0000000000e1',
  date: '2026-06-15',
  redeemed: false,
  grossCents: 100_000,
  netCents: 100_000,
  transaction: null,
  ...patch,
})

export const makeLoan = (patch: Partial<Loan> = {}): Loan => ({
  id: '00000000-0000-4000-8000-0000000000d9',
  name: 'Crédito pessoal',
  institution: 'Banco Exemplo',
  contractCents: 1_000_000,
  paidCents: 300_000,
  remainingCents: 600_000,
  installmentCents: 50_000,
  installmentsTotal: 24,
  installmentsPaid: 6,
  installmentsOverdue: 0,
  yearlyCost: 0.45,
  payroll: false,
  endsOn: '2028-06-10',
  settled: false,
  ...patch,
})
