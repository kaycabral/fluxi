import { makeEntry } from '@/features/ledger/core/fixtures'
import { projectWindow, targetFor } from '@/features/ledger/core/view'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultAccountOf, LedgerShell, newEntryDefaults, useLedgerUi } from './ledger-shell'
import { IDS, sampleData, sampleRefs } from './test-fixtures'
import { editingSheet, readingSheet } from './test-sheet'

type Result = { ok: true } | { ok: false; error: string; scopeRequired?: boolean }
const actions = {
  createEntryAction: vi.fn<(input: unknown) => Promise<Result>>(),
  updateEntryAction: vi.fn<(input: unknown) => Promise<Result>>(),
  deleteEntryAction: vi.fn<(input: unknown) => Promise<Result>>(),
  changeDayAction: vi.fn<(input: unknown) => Promise<Result>>(),
  flipBankSignAction: vi.fn<(input: unknown) => Promise<Result>>(),
}
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
  unmarkPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
}))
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
  createEntryAction: (i: unknown) => actions.createEntryAction(i),
  updateEntryAction: (i: unknown) => actions.updateEntryAction(i),
  deleteEntryAction: (i: unknown) => actions.deleteEntryAction(i),
  changeDayAction: (i: unknown) => actions.changeDayAction(i),
  flipBankSignAction: (i: unknown) => actions.flipBankSignAction(i),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const data = sampleData()
const months = projectWindow(data, '2026-12', '2027-01')
const landingOf = (id: string, month = '2026-12') => {
  const landing = months.find((m) => m.month === month)?.landings.find((l) => l.entry.id === id)
  if (landing === undefined) throw new Error(`no landing ${id}`)
  return landing
}

function Opener() {
  const { openNew, openEdit } = useLedgerUi()
  return (
    <>
      <button onClick={() => openNew()}>novo</button>
      <button onClick={() => openNew({ month: '2027-02' })}>abrir mês</button>
      <button
        onClick={() =>
          openNew({
            date: '2027-03-09',
            values: { kind: 'income', amount: '50', description: 'Pix' },
          })
        }
      >
        abrir rascunho
      </button>
      <button onClick={() => openEdit(targetFor(data, landingOf(IDS.power, '2027-01')))}>
        editar luz
      </button>
      <button onClick={() => openEdit(targetFor(data, landingOf(IDS.once)))}>editar avulso</button>
      <button
        onClick={() => {
          const landing = landingOf(IDS.once)
          openEdit(
            targetFor(data, {
              ...landing,
              entry: {
                ...landing.entry,
                fromBank: true,
                merchantName: 'Padaria Veneza',
                occurredAt: '2026-12-03T17:32:00.000Z',
                seriesId: 'series',
              },
            }),
          )
        }}
      >
        editar do banco
      </button>
      <input aria-label="campo qualquer" />
    </>
  )
}

function renderShell(refs: Partial<ReturnType<typeof sampleRefs>> = {}) {
  return render(
    <LedgerShell refs={{ ...sampleRefs(), ...refs }}>
      <Opener />
    </LedgerShell>,
  )
}

async function chooseRepeat(option: string, menu = 'Outra repetição…') {
  await userEvent.click(screen.getByRole('button', { name: menu }))
  await userEvent.click(await screen.findByRole('menuitem', { name: option }))
}

async function chooseOption(label: string, option: string) {
  await userEvent.click(screen.getByLabelText(label))
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

beforeEach(() => {
  for (const fn of Object.values(actions)) fn.mockResolvedValue({ ok: true })
})
afterEach(() => vi.clearAllMocks())

describe('defaultAccountOf', () => {
  it('is the account used the most lately, while it is active', () => {
    const refs = sampleRefs()
    const usual = refs.accounts.find((a) => a.id !== IDS.cc && !a.archived)!.id
    expect(defaultAccountOf({ ...refs, usualAccountId: usual })).toBe(usual)
    expect(defaultAccountOf({ ...refs, usualAccountId: 'archived-since' })).toBe(IDS.cc)
  })

  it('else is the first active checking account in bank order', () => {
    expect(defaultAccountOf(sampleRefs())).toBe(IDS.cc)
    expect(defaultAccountOf({ banks: [], accounts: [] })).toBe('')
  })
})

describe('useLedgerUi', () => {
  it('needs the shell', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<Opener />)).toThrow('useLedgerUi must be used inside <LedgerShell>')
  })
})

describe('new entry', () => {
  it('opens from the N shortcut (not while typing); there is no floating button', async () => {
    renderShell()
    expect(screen.queryByRole('button', { name: 'Nova transação' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('campo qualquer'))
    await userEvent.keyboard('n')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(document.body)
    await userEvent.keyboard('n')
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
  })

  it('asks before discarding what was typed, and labels both transfer accounts', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Transferência' }))
    expect(within(sheet).getByLabelText('Da conta')).toBeInTheDocument()
    expect(within(sheet).getByLabelText('Para a conta')).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Continuar editando' }))
    expect(screen.getByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
  })

  it('ignores the arrows when no tag matches', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await userEvent.type(within(sheet).getByLabelText('Tags'), 'zzz{ArrowDown}')
    expect(within(sheet).queryByRole('listbox')).not.toBeInTheDocument()
    expect(within(sheet).getByLabelText('Tags')).toHaveValue('zzz')
  })

  it('is born paid when it already happened, open from today on', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    const date = within(sheet).getByLabelText('Data')
    // Today (15/12) is still open; a past day is taken as paid.
    expect(within(sheet).getByLabelText('Já foi pago')).not.toBeChecked()
    await userEvent.clear(date)
    await userEvent.type(date, '20122026')
    expect(within(sheet).queryByLabelText('Já foi pago')).not.toBeInTheDocument()
    await userEvent.clear(date)
    await userEvent.type(date, '10122026')
    expect(within(sheet).getByLabelText('Já foi pago')).toBeChecked()
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Feira')
    await userEvent.type(within(sheet).getByLabelText('Valor'), '50,00')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalledOnce())
    expect(actions.createEntryAction.mock.calls[0]?.[0]).toMatchObject({ paid: true })
  })

  it('speaks of money received for an income or a refund', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Entrada' }))
    expect(within(sheet).getByLabelText('Já recebi')).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Transferência' }))
    expect(within(sheet).getByLabelText('Já foi pago')).toBeInTheDocument()
  })

  it('keeps a late bill open when told it was not paid', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    const date = within(sheet).getByLabelText('Data')
    await userEvent.clear(date)
    await userEvent.type(date, '10122026')
    await userEvent.click(within(sheet).getByLabelText('Já foi pago'))
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Boleto')
    await userEvent.type(within(sheet).getByLabelText('Valor'), '50,00')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalledOnce())
    expect(actions.createEntryAction.mock.calls[0]?.[0]).toMatchObject({ paid: false })
  })

  it('clears the description in one tap', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    const input = within(sheet).getByLabelText('Descrição')
    expect(within(sheet).queryByRole('button', { name: 'Limpar' })).toBeNull()
    await userEvent.type(input, 'Boleto')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Limpar' }))
    expect(input).toHaveValue('')
    expect(input).toHaveFocus()
  })

  it('asks nothing about payment on a connected account', async () => {
    renderShell({ connectedAccountIds: sampleRefs().accounts.map((a) => a.id) })
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).queryByLabelText('Já foi pago')).not.toBeInTheDocument()
  })

  it('takes the account and the kind from the filters on screen', () => {
    const refs = sampleRefs()
    const at = (search: string) => {
      window.history.replaceState(null, '', `/transacoes${search}`)
      return newEntryDefaults(refs)
    }
    const fallback = { accountId: defaultAccountOf(refs), kind: undefined }
    try {
      expect(at('')).toEqual(fallback)
      expect(at(`?conta=${IDS.cc}`)).toEqual({ accountId: IDS.cc, kind: undefined })
      expect(at('?tipo=income')).toEqual({ ...fallback, kind: 'income' })
      // More than one account left: no guess.
      const two = refs.accounts.slice(0, 2).map((a) => a.id)
      expect(at(`?conta=${two.join(',')}`)).toEqual(fallback)
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('closes the dialog with Cancelar', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByLabelText('Descrição')).toHaveFocus()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('saves an expense marked as refund with a positive amount', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Estorno loja')
    await userEvent.type(within(sheet).getByLabelText('Valor'), '50,00')
    await userEvent.click(within(sheet).getByLabelText('Estorno/reembolso'))
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalledOnce())
    expect(actions.createEntryAction.mock.calls[0]?.[0]).toMatchObject({
      fields: { kind: 'expense', amountCents: 5000 },
    })
  })

  it('opens on a given date with what the quick add typed', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'abrir rascunho' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByLabelText('Data')).toHaveValue('09/03/2027')
    expect(within(sheet).getByLabelText('Valor')).toHaveValue('50,00')
    expect(within(sheet).getByLabelText('Descrição')).toHaveValue('Pix')
    expect(within(sheet).getByRole('radio', { name: 'Entrada' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    // The date is typed dd/mm/aaaa; the entry lands on the last full date.
    const date = within(sheet).getByLabelText('Data')
    await userEvent.clear(date)
    await userEvent.type(date, '03042027')
    expect(date).toHaveValue('03/04/2027')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalledOnce())
    expect(actions.createEntryAction.mock.calls[0]?.[0]).toMatchObject({
      fields: { startMonth: '2027-04', day: 3, amountCents: 5000 },
    })
  })

  it('creates a monthly expense with tags and a category-suggested budget group', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'abrir mês' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByLabelText('Data')).toHaveValue('15/02/2027')

    await userEvent.type(within(sheet).getByLabelText('Valor'), '1.234,50')
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Academia')
    await chooseOption('Categoria', 'Academia')
    expect(within(sheet).getByLabelText('Grupo')).toHaveTextContent('Conforto')
    // Custom repetition, like Google Calendar's: every 2 months on the 3rd Monday, 3 times.
    await chooseRepeat('Personalizar…')
    const custom = await screen.findByRole('dialog', { name: 'Recorrência personalizada' })
    await userEvent.clear(within(custom).getByLabelText('Repetir a cada:'))
    await userEvent.type(within(custom).getByLabelText('Repetir a cada:'), '2')
    await userEvent.click(within(custom).getByLabelText('Na terceira segunda-feira'))
    await userEvent.click(within(custom).getByLabelText('Após'))
    await userEvent.clear(within(custom).getByLabelText('Ocorrências'))
    await userEvent.type(within(custom).getByLabelText('Ocorrências'), '3')
    await userEvent.click(within(custom).getByRole('button', { name: 'Concluir' }))
    await waitFor(() => expect(custom).not.toBeInTheDocument())
    expect(within(sheet).getByRole('switch', { name: 'Repete' })).toBeChecked()
    expect(
      within(sheet).getByText(/^A cada 2 meses na terceira segunda-feira, até jun. de 2027/),
    ).toBeInTheDocument()
    await userEvent.type(within(sheet).getByLabelText('Tags'), 'Saúde,')
    await userEvent.type(within(sheet).getByLabelText('Tags'), 'extra{Enter}')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remover tag extra' }))
    // The tags in use come up as suggestions: arrows + Enter, or a click.
    await userEvent.type(within(sheet).getByLabelText('Tags'), 'VIA')
    const suggestions = within(sheet).getByRole('listbox', { name: 'Tags em uso' })
    expect(
      within(suggestions)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['#viagem'])
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await userEvent.click(within(sheet).getByLabelText('Tags'))
    await userEvent.click(within(sheet).getByRole('option', { name: '#casa' }))
    expect(within(sheet).queryByRole('listbox')).not.toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remover tag casa' }))
    // Escape closes only the list; leaving the field adds what was typed.
    await userEvent.type(within(sheet).getByLabelText('Tags'), 'ca{ArrowUp}')
    expect(within(sheet).getByRole('option', { name: '#casa' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await userEvent.keyboard('{Escape}')
    expect(within(sheet).queryByRole('listbox')).not.toBeInTheDocument()
    expect(sheet).toBeInTheDocument()
    await userEvent.tab()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remover tag ca' }))
    await userEvent.click(within(sheet).getByRole('button', { name: 'Remover tag viagem' }))
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalledOnce())
    expect(actions.createEntryAction.mock.calls[0]?.[0]).toMatchObject({
      fields: {
        kind: 'expense',
        description: 'Academia',
        amountCents: -123450,
        accountId: IDS.cc,
        categoryId: IDS.gymCat,
        budgetGroup: 'comfort',
        tags: ['saúde'],
        startMonth: '2027-02',
        day: 15,
        recurrence: 'monthly',
        repeatEvery: 2,
        monthBy: 'weekday',
        endMonth: '2027-06',
      },
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('shows validation and server errors, and saves on a retry', async () => {
    actions.createEntryAction.mockResolvedValueOnce({ ok: false, error: 'Falhou no servidor.' })
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    expect(within(sheet).getByRole('alert')).toHaveTextContent('Informe o valor.')

    await userEvent.click(within(sheet).getByRole('radio', { name: 'Entrada' }))
    expect(within(sheet).queryByLabelText('Grupo')).not.toBeInTheDocument()
    await userEvent.type(within(sheet).getByLabelText('Valor'), '50')
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Bônus')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Falhou no servidor.')

    // The button reads "Salvando…" until the failed request settles.
    const save = await within(sheet).findByRole('button', { name: 'Salvar' }, { timeout: 5000 })
    await waitFor(() => expect(save).toBeEnabled())
    await userEvent.click(save)
    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('picks both transfer accounts, and the budget group', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await chooseOption('Grupo', 'Conforto')
    expect(within(sheet).getByLabelText('Grupo')).toHaveTextContent('Conforto')
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Transferência' }))
    await chooseOption('Da conta', 'Nubank Conta Nu')
    expect(within(sheet).getByLabelText('Da conta')).toHaveTextContent('Conta Nu')
    await chooseOption('Para a conta', 'BTG Conta')
    expect(within(sheet).getByLabelText('Para a conta')).toHaveTextContent('Conta')
  })

  it('builds income after trying the other kinds', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Transferência' }))
    expect(within(sheet).getByLabelText('Para a conta')).toHaveTextContent('Cartão')
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Saída' }))
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Entrada' }))
    await chooseOption('Categoria', 'Energia elétrica')
    // The emoji comes with the category: nothing to choose.
    expect(within(sheet).queryByRole('button', { name: /^Emoji de/ })).not.toBeInTheDocument()
    await chooseOption('Categoria', 'Salário')
    await userEvent.type(within(sheet).getByLabelText('Valor'), '100000')
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Notebook')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalledOnce())
    expect(actions.createEntryAction.mock.calls[0]?.[0]).toMatchObject({
      fields: {
        recurrence: 'none',
        kind: 'income',
        categoryId: IDS.salaryCat,
        amountCents: 100000,
      },
    })
  })
})

describe('editing', () => {
  it('asks the scope when an occurrence amount changes', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar luz' }))
    const sheet = await editingSheet()
    expect(within(sheet).getByText(/Editando jan\/27/)).toBeInTheDocument()
    const amount = within(sheet).getByLabelText('Valor')
    expect(amount).toHaveValue('260,00')

    await userEvent.clear(amount)
    await userEvent.type(amount, '30000')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    const scope = await screen.findByRole('dialog', { name: 'Aplicar a mudança em…' })
    expect(scope).toHaveTextContent('Luz em jan/27: valor R$ 260,00 → R$ 300,00')
    await userEvent.click(within(scope).getByRole('button', { name: 'Cancelar' }))
    expect(actions.updateEntryAction).not.toHaveBeenCalled()

    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    const again = await screen.findByRole('dialog', { name: 'Aplicar a mudança em…' })
    await userEvent.click(within(again).getByRole('radio', { name: /Só este mês/ }))
    await userEvent.click(within(again).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() =>
      expect(actions.updateEntryAction).toHaveBeenCalledWith(
        expect.objectContaining({ entryId: IDS.power, month: '2027-01', scope: 'one' }),
      ),
    )
  })

  it('saves series fields without asking when amount and day are unchanged', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar luz' }))
    const sheet = await editingSheet()
    await userEvent.type(within(sheet).getByLabelText('Descrição'), ' casa')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.updateEntryAction).toHaveBeenCalledOnce())
    expect(actions.updateEntryAction.mock.calls[0]?.[0]).toMatchObject({
      scope: null,
      fields: { description: 'Luz casa' },
    })
  })

  it('deletes an occurrence with a scope and a one-off entry directly', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar luz' }))
    let sheet = await editingSheet()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Excluir' }))
    const scope = await screen.findByRole('dialog', { name: 'Excluir em…' })
    await userEvent.click(within(scope).getByRole('button', { name: 'Excluir' }))
    await waitFor(() =>
      expect(actions.deleteEntryAction).toHaveBeenCalledWith({
        entryId: IDS.power,
        month: '2027-01',
        scope: 'future',
      }),
    )

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'editar avulso' }))
    sheet = await editingSheet()
    actions.deleteEntryAction.mockResolvedValueOnce({ ok: false, error: 'Não encontrado.' })
    await userEvent.click(within(sheet).getByRole('button', { name: 'Excluir' }))
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Não encontrado.')
    expect(actions.deleteEntryAction).toHaveBeenLastCalledWith({
      entryId: IDS.once,
      month: null,
      scope: 'all',
    })
  })

  it('takes an expense out of its budget group', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar avulso' }))
    const sheet = await editingSheet()
    await chooseOption('Grupo', 'Conforto')
    await chooseOption('Grupo', 'Sem grupo')
    expect(within(sheet).getByLabelText('Grupo')).toHaveTextContent('Sem grupo')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.updateEntryAction).toHaveBeenCalled())
    expect(actions.updateEntryAction.mock.calls.at(-1)?.[0]).toMatchObject({
      fields: { budgetGroup: null },
    })
  })

  it('duplicates into a new entry', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar avulso' }))
    const sheet = await editingSheet()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Duplicar' }))
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
    expect(screen.getByLabelText('Descrição')).toHaveValue('Avulso (cópia)')
  })

  it('locks what the bank owns and saves only the user fields of a bank entry', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar do banco' }))
    const sheet = await editingSheet()
    expect(sheet).toHaveAccessibleDescription('Valor, data e conta vêm do banco.')
    expect(within(sheet).getByText('Padaria Veneza')).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: /Excluir/ })).not.toBeInTheDocument()
    expect(within(sheet).getByText(/às 14:32/)).toBeInTheDocument()
    // Told, not offered as fields.
    for (const field of ['Data', 'Valor']) {
      expect(within(sheet).queryByLabelText(field)).not.toBeInTheDocument()
    }
    expect(within(sheet).getByLabelText('Categoria')).toBeEnabled()
    await userEvent.clear(within(sheet).getByLabelText('Descrição'))
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Farmácia')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.updateEntryAction).toHaveBeenCalledOnce())
    expect(actions.updateEntryAction.mock.calls[0]?.[0]).toMatchObject({
      entryId: IDS.once,
      fields: { description: 'Farmácia', amountCents: -700000, day: 3 },
    })
  })

  const openSheet = async (button: string, refs = {}) => {
    renderShell(refs)
    await userEvent.click(screen.getByRole('button', { name: button }))
    const sheet = await editingSheet()
    const toggle = (name: string) => within(sheet).getByRole('switch', { name })
    const save = async () => {
      await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
      await waitFor(() => expect(actions.updateEntryAction).toHaveBeenCalledOnce())
      return actions.updateEntryAction.mock.calls[0]?.[0]
    }
    return { sheet, toggle, save }
  }

  it('makes a bank entry a subscription, which repeats, with the form’s own save', async () => {
    const { sheet, toggle, save } = await openSheet('editar do banco')
    expect(toggle('Repete')).not.toBeChecked()
    await userEvent.click(toggle('Assinatura'))
    expect(toggle('Repete')).toBeChecked()
    expect(within(sheet).getByText('Mensal no dia 3. Próxima em 03/01/2027.')).toBeInTheDocument()
    expect(await save()).toMatchObject({
      fields: { recurrence: 'monthly', subscription: true, startMonth: '2026-12', day: 3 },
    })
  })

  it('shows the series a bank entry belongs to, and ends it by turning it off', async () => {
    const series = { series: { ...makeEntry(), subscription: true } }
    const { toggle, save } = await openSheet('editar do banco', { series })
    expect(toggle('Assinatura')).toBeChecked()
    await userEvent.click(toggle('Repete'))
    expect(toggle('Assinatura')).not.toBeChecked()
    expect(await save()).toMatchObject({ fields: { recurrence: 'none', subscription: false } })
  })

  it('says when the series of a bank entry is over, and copies the entry alone', async () => {
    const series = {
      series: {
        ...makeEntry({ startMonth: '2026-01', day: 3, endMonth: '2026-12' }),
        subscription: false,
      },
    }
    const { sheet, toggle } = await openSheet('editar do banco', { series })
    expect(toggle('Repete')).not.toBeChecked()
    expect(within(sheet).getByText('Encerrada em dez/26.')).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Duplicar' }))
    const copy = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(copy).getByRole('switch', { name: 'Repete' })).not.toBeChecked()
    expect(within(copy).queryByText('Encerrada em dez/26.')).not.toBeInTheDocument()
  })

  it('goes on with one that ended, by the rule it had', async () => {
    const yearly = makeEntry({
      recurrence: 'yearly',
      startMonth: '2025-12',
      day: 3,
      endMonth: '2026-12',
    })
    const { toggle, save } = await openSheet('editar do banco', {
      series: { series: { ...yearly, subscription: false } },
    })
    await userEvent.click(toggle('Repete'))
    expect(toggle('Repete')).toBeChecked()
    expect(await save()).toMatchObject({ fields: { recurrence: 'yearly', endMonth: null } })
  })

  it('ends a series made by hand from one of its months, with no scope to choose', async () => {
    const { sheet, toggle, save } = await openSheet('editar luz')
    await userEvent.click(toggle('Repete'))
    await userEvent.clear(within(sheet).getByLabelText('Valor'))
    await userEvent.type(within(sheet).getByLabelText('Valor'), '9900')
    expect(await save()).toMatchObject({
      month: '2027-01',
      scope: null,
      fields: { recurrence: 'none', amountCents: -9900 },
    })
  })

  it('makes a one-off planned by hand a monthly subscription', async () => {
    const { toggle, save } = await openSheet('editar avulso')
    await userEvent.click(toggle('Assinatura'))
    expect(toggle('Repete')).toBeChecked()
    // Turned off, it still repeats; and on again, nothing else changes.
    await userEvent.click(toggle('Assinatura'))
    expect(toggle('Repete')).toBeChecked()
    await userEvent.click(toggle('Assinatura'))
    expect(await save()).toMatchObject({ fields: { recurrence: 'monthly', subscription: true } })
  })

  it('flips the direction of a bank entry, and reports a refusal', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar avulso' }))
    const manual = await editingSheet()
    expect(
      within(manual).queryByRole('button', { name: /^Inverter entrada\/saída/ }),
    ).not.toBeInTheDocument()
    await userEvent.click(within(manual).getByRole('button', { name: 'Cancelar' }))
    // Back to reading first; closing is another step.
    const [close] = within(await readingSheet()).getAllByRole('button', { name: 'Fechar' })
    await userEvent.click(close ?? manual)

    await userEvent.click(screen.getByRole('button', { name: 'editar do banco' }))
    const sheet = await editingSheet()
    actions.flipBankSignAction.mockResolvedValueOnce({ ok: false, error: 'Não encontrado.' })
    await userEvent.click(within(sheet).getByRole('button', { name: /^Inverter entrada\/saída/ }))
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Não encontrado.')
    expect(actions.flipBankSignAction).toHaveBeenCalledWith({ entryId: IDS.once })

    const flip = within(sheet).getByRole('button', { name: /^Inverter entrada\/saída/ })
    await waitFor(() => expect(flip).toBeEnabled())
    await userEvent.click(flip)
    await waitFor(() => expect(actions.flipBankSignAction).toHaveBeenCalledTimes(2))
    await waitFor(
      () =>
        expect(screen.queryByRole('dialog', { name: 'Editar transação' })).not.toBeInTheDocument(),
      { timeout: 5000 },
    )
    expect(actions.flipBankSignAction).toHaveBeenCalledTimes(2)
  })
})

describe('entry editor on phones', () => {
  const width = window.innerWidth
  beforeEach(() => {
    window.innerWidth = 390
  })
  afterEach(() => {
    window.innerWidth = width
  })

  it('is a sheet with ✕, the title and the ✓ that saves', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'novo' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    await userEvent.type(within(sheet).getByLabelText('Descrição'), 'Mercado')
    await userEvent.type(within(sheet).getByLabelText('Valor'), '10')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(actions.createEntryAction).toHaveBeenCalled())
  })

  it('only offers to save once something changed', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar avulso' }))
    const sheet = await editingSheet()
    const save = within(sheet).getByRole('button', { name: 'Salvar' })
    expect(save).toBeDisabled()
    const name = within(sheet).getByLabelText('Descrição')
    await userEvent.type(name, 'x')
    expect(save).toBeEnabled()
    await userEvent.type(name, '{Backspace}')
    expect(save).toBeDisabled()
  })

  it('duplicates and deletes from the bar when editing', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar avulso' }))
    const sheet = await editingSheet()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Duplicar' }))
    expect(within(sheet).getByDisplayValue(/\(cópia\)$/)).toBeInTheDocument()
    // The copy is unsaved: closing asks before discarding it.
    await userEvent.click(within(sheet).getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'editar avulso' }))
    const again = await editingSheet()
    await userEvent.click(within(again).getByRole('button', { name: 'Excluir transação' }))
    await waitFor(() => expect(actions.deleteEntryAction).toHaveBeenCalled())
  })

  it('has no delete for an entry the bank owns', async () => {
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'editar do banco' }))
    const sheet = await editingSheet()
    expect(within(sheet).queryByRole('button', { name: /Excluir/ })).not.toBeInTheDocument()
  })
})
