import type { SamePartyCandidate } from '@/features/ledger/core/same-party'
import { projectWindow, targetFor } from '@/features/ledger/core/view'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LedgerShell, useLedgerUi } from './ledger-shell'
import { PartyDialog, partyOfferWorthIt, type PartyOffer } from './party-dialog'
import { IDS, sampleData, sampleRefs } from './test-fixtures'
import { editingSheet } from './test-sheet'

type Result = { ok: true } | { ok: false; error: string }
const actions = {
  findSamePartyAction: vi.fn<(input: unknown) => Promise<unknown>>(),
  renameEntriesAction: vi.fn<(input: unknown) => Promise<Result>>(),
  rememberPartyCategoryAction: vi.fn<(input: unknown) => Promise<Result>>(),
  categorizeEntriesAction: vi.fn<(input: unknown) => Promise<Result>>(),
  findSimilarAction: vi.fn<(input: unknown) => Promise<unknown>>(),
  updateEntryAction: vi.fn<(input: unknown) => Promise<Result>>(),
}
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
  unmarkPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
}))
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  findSimilarAction: (i: unknown) => actions.findSimilarAction(i),
  categorizeEntriesAction: (i: unknown) => actions.categorizeEntriesAction(i),
}))
vi.mock('@/features/ledger/adapters/actions/rename', () => ({
  findSamePartyAction: (i: unknown) => actions.findSamePartyAction(i),
  renameEntriesAction: (i: unknown) => actions.renameEntriesAction(i),
  rememberPartyCategoryAction: (i: unknown) => actions.rememberPartyCategoryAction(i),
}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({
  createEntryAction: vi.fn(),
  updateEntryAction: (i: unknown) => actions.updateEntryAction(i),
  deleteEntryAction: vi.fn(),
  changeDayAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/undo', () => ({
  undoAction: vi.fn(),
  forgetUndoAction: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const REF = '00000000-0000-4000-8000-00000000e001'
const A = '00000000-0000-4000-8000-00000000e002'
const B = '00000000-0000-4000-8000-00000000e003'
const C = '00000000-0000-4000-8000-00000000e004'

const candidate = (over: Partial<SamePartyCandidate>): SamePartyCandidate => ({
  id: A,
  kind: 'expense',
  description: 'Pix enviado',
  categoryId: null,
  budgetGroup: null,
  date: '2026-11-12',
  accountId: IDS.cc,
  amountCents: -5000,
  ...over,
})

const offer = (over: Partial<PartyOffer> = {}): PartyOffer => ({
  reference: { id: REF, description: 'Diarista', bankDescription: 'Pix enviado' },
  known: true,
  partyKind: 'p',
  partyName: 'Maria da Silva',
  remembered: { name: null, category: null },
  candidates: [
    candidate({}),
    candidate({ id: B, categoryId: IDS.powerCat, budgetGroup: 'essential' }),
    candidate({ id: C, kind: 'income', amountCents: 5000, description: 'Pix recebido' }),
  ],
  kind: 'expense',
  name: null,
  category: null,
  ...over,
})

beforeEach(() => {
  for (const fn of [
    actions.renameEntriesAction,
    actions.rememberPartyCategoryAction,
    actions.categorizeEntriesAction,
    actions.updateEntryAction,
  ])
    fn.mockResolvedValue({ ok: true })
})
afterEach(() => vi.clearAllMocks())

describe('partyOfferWorthIt', () => {
  it('needs a known party and something new', () => {
    expect(partyOfferWorthIt(offer({ name: 'Diarista' }))).toBe(true)
    expect(partyOfferWorthIt(offer({ known: false, name: 'Diarista' }))).toBe(false)
    expect(partyOfferWorthIt(offer())).toBe(false)
    // Already remembered and on every other entry: nothing to offer.
    expect(
      partyOfferWorthIt(
        offer({
          name: 'Diarista',
          remembered: { name: 'Diarista', category: null },
          candidates: [candidate({ description: 'Diarista' })],
        }),
      ),
    ).toBe(false)
    const category = { categoryId: IDS.gymCat, budgetGroup: 'comfort' }
    expect(partyOfferWorthIt(offer({ category }))).toBe(true)
    expect(
      partyOfferWorthIt(
        offer({ category: { categoryId: null, budgetGroup: null }, candidates: [] }),
      ),
    ).toBe(false)
    expect(
      partyOfferWorthIt(offer({ category, remembered: { name: null, category }, candidates: [] })),
    ).toBe(false)
  })
})

describe('PartyDialog', () => {
  it('renames every other entry of the party and remembers the name', async () => {
    const onDone = vi.fn()
    render(<PartyDialog offer={offer({ name: 'Diarista' })} refs={sampleRefs()} onDone={onDone} />)
    expect(
      screen.getByRole('heading', { name: 'Usar em outras transações de Maria da Silva?' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/pessoa ou empresa pelo documento/)).toBeInTheDocument()
    const boxes = within(
      screen.getByRole('list', { name: 'Transações da mesma empresa ou pessoa' }),
    ).getAllByRole('checkbox')
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'true', 'true'])
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar a 3' }))
    expect(actions.renameEntriesAction).toHaveBeenCalledWith({
      entryIds: [REF, A, B, C],
      name: 'Diarista',
      rememberFromEntryId: REF,
    })
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('categorizes only the same direction, preselecting the uncategorized', async () => {
    const onDone = vi.fn()
    const category = { categoryId: IDS.gymCat, budgetGroup: 'comfort' }
    render(
      <PartyDialog
        offer={offer({ category, partyKind: 'm', partyName: null })}
        refs={sampleRefs()}
        onDone={onDone}
      />,
    )
    expect(screen.getByRole('heading', { name: /mesma empresa\?$/ })).toBeInTheDocument()
    const boxes = within(
      screen.getByRole('list', { name: 'Transações da mesma empresa ou pessoa' }),
    ).getAllByRole('checkbox')
    // The income is not listed; the categorized one shows what it has, unchecked.
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    expect(screen.getByText(/Energia elétrica · Essencial/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar a 1' }))
    expect(actions.categorizeEntriesAction).toHaveBeenCalledWith({
      entryIds: [REF, A],
      ...category,
    })
    expect(actions.rememberPartyCategoryAction).toHaveBeenCalledWith({ entryId: REF, ...category })
    expect(actions.renameEntriesAction).not.toHaveBeenCalled()
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('can only remember for next ones, or apply without remembering', async () => {
    const category = { categoryId: IDS.gymCat, budgetGroup: 'comfort' }
    render(
      <PartyDialog
        offer={offer({ category, candidates: [] })}
        refs={sampleRefs()}
        onDone={vi.fn()}
      />,
    )
    const only = screen.getByRole('button', { name: 'Só nas próximas' })
    await userEvent.click(screen.getByLabelText(/Usar nas próximas/))
    expect(only).toBeDisabled()
    await userEvent.click(screen.getByLabelText(/Usar nas próximas/))
    await userEvent.click(only)
    expect(actions.rememberPartyCategoryAction).toHaveBeenCalledOnce()
    expect(actions.categorizeEntriesAction).not.toHaveBeenCalled()
  })

  it('shows a server error and closes with "Agora não" or Escape', async () => {
    actions.renameEntriesAction.mockResolvedValue({ ok: false, error: 'Falhou.' })
    const onDone = vi.fn()
    render(<PartyDialog offer={offer({ name: 'Diarista' })} refs={sampleRefs()} onDone={onDone} />)
    await userEvent.click(screen.getByLabelText(/Pix recebido/, { selector: `button#party-${C}` }))
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar a 2' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Falhou.')
    const later = screen.getByRole('button', { name: 'Agora não' })
    await waitFor(() => expect(later).toBeEnabled())
    await userEvent.click(later)
    expect(onDone).toHaveBeenCalledTimes(1)
    await userEvent.keyboard('{Escape}')
    expect(onDone).toHaveBeenCalledTimes(2)
  })
})

describe('the entry form, on a bank entry of a known party', () => {
  const data = sampleData()
  const [december] = projectWindow(data, '2026-12', '2026-12')
  const landing = december?.landings.find((l) => l.entry.id === IDS.once)

  function Opener() {
    const { openEdit } = useLedgerUi()
    if (landing === undefined) throw new Error('no landing')
    const entry = { ...landing.entry, fromBank: true, bankDescription: 'Pix enviado' }
    return <button onClick={() => openEdit(targetFor(data, { ...landing, entry }))}>editar</button>
  }

  async function open() {
    render(
      <LedgerShell refs={sampleRefs()}>
        <Opener />
      </LedgerShell>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'editar' }))
    return within(await editingSheet()).getByLabelText('Descrição')
  }

  it('offers the party after a rename', async () => {
    actions.findSamePartyAction.mockResolvedValue({ ok: true, data: offer() })
    const field = await open()
    await userEvent.clear(field)
    // Only once it is empty: the bank's own name, which it goes back to.
    expect(field).toHaveAttribute('placeholder', 'Pix enviado')
    await userEvent.type(field, 'Diarista')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(
      await screen.findByText('Usar em outras transações de Maria da Silva?'),
    ).toBeInTheDocument()
    expect(actions.findSimilarAction).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Agora não' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull())
  })

  it('goes back to the bank name when cleared, offering nothing', async () => {
    actions.findSamePartyAction.mockResolvedValue({ ok: true, data: offer() })
    const field = await open()
    await userEvent.clear(field)
    expect(field).toHaveAttribute('placeholder', 'Pix enviado')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.updateEntryAction).toHaveBeenCalledOnce())
    expect(actions.updateEntryAction.mock.calls[0]?.[0]).toMatchObject({
      fields: { description: 'Pix enviado' },
    })
    expect(actions.findSamePartyAction).not.toHaveBeenCalled()
  })

  it('falls back to similar entries when the party is unknown', async () => {
    actions.findSamePartyAction.mockResolvedValue({ ok: true, data: offer({ known: false }) })
    actions.findSimilarAction.mockResolvedValue({
      ok: true,
      data: { reference: {}, candidates: [] },
    })
    await open()
    await userEvent.click(screen.getByLabelText('Categoria'))
    await userEvent.click(await screen.findByRole('option', { name: 'Academia' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.findSimilarAction).toHaveBeenCalled())
  })

  it('just closes after a rename when the party lookup fails', async () => {
    actions.findSamePartyAction.mockRejectedValue(new Error('down'))
    const field = await open()
    await userEvent.clear(field)
    await userEvent.type(field, 'Diarista')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull())
    expect(actions.findSamePartyAction).toHaveBeenCalledOnce()
    expect(actions.updateEntryAction).toHaveBeenCalledOnce()
  })
})
