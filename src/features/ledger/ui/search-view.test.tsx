import { markPaidAction, unmarkPaidAction } from '@/features/ledger/adapters/actions/payments'
import { makeEntry } from '@/features/ledger/core/fixtures'
import {
  EMPTY_SEARCH_QUERY,
  parseSearchParams,
  type SearchQuery,
} from '@/features/ledger/core/search'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LedgerShell } from './ledger-shell'
import { SearchView } from './search-view'
import {
  blockOf,
  IDS,
  sampleData,
  sampleDataWithBenefit,
  sampleRefs,
  windowOf,
} from './test-fixtures'
import { transactionsHref } from './transactions-link'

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
vi.mock('next/navigation', async () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: (await import('./test-navigation')).useTestSearchParams,
}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({
  createEntryAction: vi.fn(),
  updateEntryAction: vi.fn(),
  deleteEntryAction: vi.fn(),
  changeDayAction: vi.fn(),
}))

const TODAY = '2026-12-15'

function renderSearch(
  query: Partial<SearchQuery> = {},
  data = sampleData(),
  filtersOwner?: string,
) {
  history.replaceState(null, '', transactionsHref({ ...EMPTY_SEARCH_QUERY, ...query }))
  return render(
    <LedgerShell refs={sampleRefs()}>
      <SearchView data={data} today={TODAY} filtersOwner={filtersOwner} />
    </LedgerShell>,
  )
}

function list() {
  return screen.getByRole('list')
}

function rows() {
  return within(list())
    .getAllByRole('listitem')
    .filter((li) => li.dataset.slot !== 'list-section')
}

function days() {
  return within(list())
    .getAllByRole('heading', { level: 3 })
    .map((h) => h.textContent)
}

/** The query in the URL. */
function remembered(): SearchQuery {
  return parseSearchParams(new URLSearchParams(location.search))
}

async function openFilters() {
  await userEvent.click(screen.getByRole('button', { name: /Filtros/ }))
}

/** Picks `option` inside the `filter` drill of the filters menu (it closes on pick). */
async function pick(filter: string, option: string) {
  await openFilters()
  await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${filter}`) }))
  await userEvent.click(await screen.findByRole('menuitemradio', { name: option }))
}

async function typePeriod(from: string, to: string) {
  await pick('Período', 'Personalizado…')
  const dialog = within(await screen.findByRole('dialog', { name: 'Período' }))
  await userEvent.clear(dialog.getByLabelText('De'))
  await userEvent.type(dialog.getByLabelText('De'), from)
  await userEvent.clear(dialog.getByLabelText('Até'))
  await userEvent.type(dialog.getByLabelText('Até'), to)
  await userEvent.click(dialog.getByRole('button', { name: 'Aplicar' }))
}

beforeEach(() => history.replaceState(null, '', '/transacoes'))

afterEach(() => vi.clearAllMocks())

describe('SearchView', () => {
  it('lists what happened up to today, newest first', () => {
    renderSearch()
    // Luz lands today; nothing after it is here.
    expect(days()[0]).toBe('Hoje')
    expect(days().at(-1)).toBe('Terça-feira, 15 de setembro')
  })

  it('lists the days ahead of a chosen period, paged', async () => {
    renderSearch({ from: '2026-12-16', sort: 'asc' })
    expect(screen.getByRole('heading', { name: 'Transações' })).toBeInTheDocument()
    expect(rows()).toHaveLength(50)
    // One heading per day, the date leaves the rows.
    expect(days()[0]).toBe('Domingo, 20 de dezembro')
    expect(new Set(days()).size).toBe(days().length)
    expect(rows()[0]?.textContent).not.toMatch(/\d{2}\/\d{2}\/\d{2}/)
    await userEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(rows().length).toBeGreaterThan(0)
  })

  it('floats the create action on phones', async () => {
    const width = window.innerWidth
    window.innerWidth = 390
    try {
      renderSearch()
      const fab = screen
        .getAllByRole('button', { name: 'Nova transação' })
        .find((b) => b.dataset.slot === 'floating-action')
      await userEvent.click(fab ?? document.body)
      expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
    } finally {
      window.innerWidth = width
    }
  })

  it('creates an entry from beside the title', async () => {
    renderSearch()
    await userEvent.click(screen.getByRole('button', { name: 'Nova transação' }))
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
  })

  it('marks paid in the sheet, never from a shortcut on the row', async () => {
    renderSearch({ text: 'luz' })
    expect(within(list()).queryByRole('button', { name: /^Marcar como pago/ })).toBeNull()
    await userEvent.click(
      within(list()).getAllByRole('button', { name: /Luz/ })[0] ?? document.body,
    )
    const sheet = await screen.findByRole('dialog', { name: 'Editar transação' })
    const paid = within(sheet).getByRole('switch', { name: 'Pago' })
    expect(paid).not.toBeChecked()
    await userEvent.click(paid)
    expect(paid).toBeChecked()
    await vi.waitFor(() => expect(markPaidAction).toHaveBeenCalled())
  })

  it('puts the paid switch back when marking fails, and unmarks a paid one', async () => {
    vi.mocked(markPaidAction).mockResolvedValueOnce({ ok: false, error: 'Falhou.' })
    renderSearch({ text: 'luz' })
    await userEvent.click(
      within(list()).getAllByRole('button', { name: /Luz/ })[0] ?? document.body,
    )
    const sheet = await screen.findByRole('dialog', { name: 'Editar transação' })
    const paid = within(sheet).getByRole('switch', { name: 'Pago' })
    await userEvent.click(paid)
    await vi.waitFor(() => expect(paid).not.toBeChecked())
    await userEvent.click(paid)
    await vi.waitFor(() => expect(paid).toBeChecked())
    expect(within(sheet).getByText(/^Em \d{2}\/\d{2}\.$/)).toBeInTheDocument()
    await userEvent.click(paid)
    await vi.waitFor(() => expect(unmarkPaidAction).toHaveBeenCalled())
    expect(paid).not.toBeChecked()
  })

  it('keeps the filters per owner and brings them back to a bare URL', async () => {
    localStorage.clear()
    const { unmount } = renderSearch({}, sampleData(), 'u1:s1')
    await pick('Tipo', 'Saídas')
    unmount()
    // Back from another page: no query in the URL, the saved one returns.
    history.replaceState(null, '', '/transacoes')
    render(
      <LedgerShell refs={sampleRefs()}>
        <SearchView data={sampleData()} today={TODAY} filtersOwner="u1:s1" />
      </LedgerShell>,
    )
    await vi.waitFor(() => expect(remembered().kind).toBe('expense'))
    // Another owner (user or space) starts clean.
    history.replaceState(null, '', '/transacoes')
    expect(localStorage.getItem('fluxi:transacoes:filtros:u2:s1')).toBeNull()
  })

  it('shows no totals above the list', () => {
    renderSearch({ text: 'luz', from: '2026-12-01', to: '2026-12-31' })
    expect(screen.queryByRole('status', { name: 'Resumo' })).not.toBeInTheDocument()
  })

  it('sorts oldest first when asked', async () => {
    renderSearch()
    await pick('Ordenar por', 'Mais antigas primeiro')
    expect(remembered().sort).toBe('asc')
    expect(days()[0]).toBe('Terça-feira, 15 de setembro')
  })

  it('shows a chosen period whole', () => {
    renderSearch({ from: '2026-12-01', to: '2026-12-31' })
    expect(days()[0]).toBe('Sexta-feira, 25 de dezembro')
    expect(days().at(-1)).toMatch(/de dezembro$/)
  })

  it('offers what comes next when there is nothing up to today', async () => {
    renderSearch({ text: 'buffet' })
    expect(screen.getByText('Nada até hoje com esses filtros.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver as próximas' }))
    expect(remembered()).toMatchObject({ text: 'buffet', from: '2026-12-16', sort: 'asc' })
    expect(rows().length).toBeGreaterThan(0)
  })

  it('starts and ends the selection from the filters menu', async () => {
    renderSearch()
    await openFilters()
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Selecionar' }))
    expect(within(list()).getAllByRole('checkbox').length).toBeGreaterThan(0)
    await openFilters()
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Concluir seleção' }))
    expect(within(list()).queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('says nothing happened yet when every entry is ahead', () => {
    const data = sampleData()
    renderSearch({}, { ...data, entries: data.entries.filter((e) => e.id === IDS.buffet) })
    expect(screen.getByText('Nada até hoje.')).toBeInTheDocument()
  })

  describe('with older months still on the server', () => {
    const whole = () => {
      const data = sampleData()
      const old = makeEntry({
        id: 'old',
        description: 'Geladeira',
        recurrence: 'none',
        accountId: IDS.cc,
        startMonth: '2024-02',
        amountCents: -250000,
      })
      return { ...data, entries: [old, ...data.entries] }
    }
    const fetchMock = vi.fn<(url: string) => Promise<Response>>()
    beforeEach(() => {
      vi.stubGlobal('fetch', fetchMock)
    })
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('never says nothing was found before reading them all', async () => {
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      fetchMock.mockImplementation(async (url) => {
        await gate
        const params = new URL(url, 'http://x').searchParams
        return Response.json(blockOf(whole(), params.get('from') ?? '', params.get('before') ?? ''))
      })
      renderSearch({ text: 'geladeira' }, windowOf(whole(), '2026-10'))
      expect(screen.getAllByText('Buscando nas mais antigas…').length).toBeGreaterThan(0)
      expect(screen.queryByText(/Nenhuma transação/)).not.toBeInTheDocument()
      release()
      expect(await screen.findByRole('button', { name: /Geladeira/ })).toBeInTheDocument()
      await vi.waitFor(() =>
        expect(screen.queryByText('Buscando nas mais antigas…')).not.toBeInTheDocument(),
      )
    })

    it('reads the rest behind the latest ones, and says so at the end of the list', async () => {
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      fetchMock.mockImplementation(async (url) => {
        await gate
        const params = new URL(url, 'http://x').searchParams
        return Response.json(blockOf(whole(), params.get('from') ?? '', params.get('before') ?? ''))
      })
      renderSearch({}, windowOf(whole(), '2026-12'))
      expect(days()[0]).toBe('Hoje')
      expect(screen.getByText('Carregando as mais antigas…')).toBeInTheDocument()
      release()
      expect(await screen.findByRole('button', { name: /Geladeira/ })).toBeInTheDocument()
    })

    it('waits for the months of an older period, instead of calling it empty', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 503 }))
      renderSearch({ from: '2024-02-01', to: '2024-02-28' }, windowOf(whole(), '2026-10'))
      expect(await screen.findByText('Faltam as transações mais antigas')).toBeInTheDocument()
    })

    it('says so and tries again when they cannot be read', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 503 }))
      renderSearch({ text: 'geladeira' }, windowOf(whole(), '2026-10'))
      expect(await screen.findByText('Faltam as transações mais antigas')).toBeInTheDocument()
      const tries = fetchMock.mock.calls.length
      await userEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }))
      await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(tries))
    })
  })

  it('reaches far-future days', () => {
    renderSearch({ from: '2030-01-01', to: '2030-12-31', text: 'luz' })
    expect(rows()).toHaveLength(12)
    expect(days().every((d) => d?.endsWith('de 2030'))).toBe(true)
  })

  it('opens an occurrence in the sheet', async () => {
    renderSearch({ kind: 'transfer' })
    expect(within(list()).getAllByText('interna').length).toBeGreaterThan(0)
    await userEvent.click(
      within(list()).getAllByRole('button', { name: /Para o Nubank/ })[0] ?? document.body,
    )
    expect(await screen.findByRole('dialog', { name: 'Editar transação' })).toBeInTheDocument()
  })

  it('values transfers inside the filtered account', () => {
    renderSearch({ accounts: [IDS.nucc], kind: 'transfer' })
    expect(screen.queryByText('interna')).not.toBeInTheDocument()
    expect(screen.getAllByText('R$ 400,00').length).toBeGreaterThan(0)
  })

  it('shows installments and parts on each row', () => {
    renderSearch({ to: '2026-12-31' })
    // The badge (wider screens) and the mark after the title (phones).
    expect(screen.getAllByText('1/12')).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'Parcela 1/12' })).toBeInTheDocument()
    expect(screen.getAllByText('Adiantamento').length).toBeGreaterThan(0)
  })

  it('marks a monthly entry as repeating after its title', () => {
    renderSearch({ text: 'luz' })
    expect(screen.getAllByRole('img', { name: 'Todo mês' }).length).toBeGreaterThan(0)
  })

  it('filters on Enter and remembers the search', async () => {
    renderSearch()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar transações' }), 'luz{Enter}')
    expect(rows().every((r) => r.textContent?.includes('Luz'))).toBe(true)
    expect(remembered().text).toBe('luz')
  })

  it('starts from the query this browser left', () => {
    renderSearch({ text: 'luz' })
    expect(screen.getByRole('searchbox', { name: 'Buscar transações' })).toHaveValue('luz')
    expect(rows().every((r) => r.textContent?.includes('Luz'))).toBe(true)
  })

  it('filters by day range', async () => {
    renderSearch()
    await typePeriod('01/01/2027', '31/01/2027')
    expect(remembered()).toMatchObject({ from: '2027-01-01', to: '2027-01-31' })
    expect(days().every((d) => d?.endsWith('de janeiro de 2027'))).toBe(true)
  })

  it('keeps Até on or after De', async () => {
    renderSearch({ from: '2026-12-01', to: '2027-01-31' })
    await pick('Período', 'Personalizado…')
    const dialog = within(await screen.findByRole('dialog', { name: 'Período' }))
    expect(dialog.getByLabelText('De')).toHaveValue('01/12/2026')
    expect(dialog.getByLabelText('Até')).toHaveValue('31/01/2027')
    await userEvent.clear(dialog.getByLabelText('Até'))
    await userEvent.type(dialog.getByLabelText('Até'), '01/11/2026')
    await userEvent.click(dialog.getByRole('button', { name: 'Aplicar' }))
    expect(remembered()).toMatchObject({ from: '2026-12-01', to: '2026-12-01' })
  })

  it('remembers the filters behind the Filtros button', async () => {
    renderSearch()
    expect(screen.queryByRole('menuitem', { name: /^Tipo/ })).not.toBeInTheDocument()
    await pick('Tipo', 'Saídas')
    await pick('Grupo', 'Conforto')
    await pick('Tag', '#casa')
    await pick('Categoria', 'Contas (todas)')
    await pick('Status', 'Não pagos')
    await pick('Dinheiro', 'Disponível')
    // From "Todos os bancos", unchecking BTG leaves every other bank.
    await openFilters()
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Banco/ }))
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'BTG' }))
    expect(remembered()).toMatchObject({
      kind: 'expense',
      budgetGroup: 'comfort',
      tag: 'casa',
      category: 'g:Contas',
      banks: [IDS.nu],
      status: 'unpaid',
      money: 'available',
    })
  })

  it('goes back to every budget group with Todos', async () => {
    renderSearch({ budgetGroup: 'comfort' })
    await pick('Grupo', 'Todos')
    expect(remembered().budgetGroup).toBe('')
  })

  it('counts the filters in use on the button', () => {
    renderSearch({ text: 'luz', kind: 'expense', status: 'paid', from: '2027-01-01' })
    expect(screen.getByRole('button', { name: 'Filtros (3)' })).toBeInTheDocument()
  })

  it('lists only benefit occurrences with Benefícios', () => {
    renderSearch({ money: 'benefit', from: '2026-12-01' }, sampleDataWithBenefit())
    expect(screen.getAllByText('Mercado VA').length).toBeGreaterThan(0)
    expect(screen.queryByText('Luz')).not.toBeInTheDocument()
  })

  it('marks paid and received occurrences', () => {
    const data = sampleData()
    renderSearch(
      { to: '2026-12-31' },
      {
        ...data,
        payments: [
          { entryId: IDS.power, month: '2026-12', partId: null, paidOn: '2026-12-15' },
          {
            entryId: IDS.salary,
            month: '2026-12',
            partId: data.parts[0]?.id ?? null,
            paidOn: '2026-12-20',
          },
        ],
      },
    )
    expect(within(list()).getByText('Pago')).toBeInTheDocument()
    expect(within(list()).getByText('Recebido')).toBeInTheDocument()
  })

  it("names a Pix's other side on the row", () => {
    const data = sampleData()
    renderSearch(
      { text: 'avulso' },
      {
        ...data,
        entries: data.entries.map((e) =>
          e.id === IDS.once ? { ...e, fromBank: true, counterpartyName: 'Maria da Silva' } : e,
        ),
      },
    )
    expect(list()).toHaveTextContent('Maria da Silva')
  })

  it('keeps only the category once there is one, not the other side too', () => {
    const data = sampleData()
    renderSearch(
      { text: 'avulso' },
      {
        ...data,
        entries: data.entries.map((e) =>
          e.id === IDS.once
            ? { ...e, fromBank: true, counterpartyName: 'Maria da Silva', categoryId: IDS.gymCat }
            : e,
        ),
      },
    )
    expect(list()).toHaveTextContent('Academia')
    expect(list()).not.toHaveTextContent('Maria da Silva')
  })

  it('marks the entries that come from the bank', async () => {
    const data = sampleData()
    renderSearch(
      { text: 'avulso' },
      {
        ...data,
        entries: data.entries.map((e) =>
          e.id === IDS.once ? { ...e, fromBank: true, merchantName: 'Padaria Veneza' } : e,
        ),
      },
    )
    expect(list()).toHaveTextContent('Padaria Veneza')
    // Beside the account: on its own line on phones, in the column on wider screens.
    const marks = within(list()).getAllByRole('img', { name: 'Vem do banco' })
    expect(marks).toHaveLength(2)
    const mark = marks[0]!
    await userEvent.hover(mark)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Vem do banco')
  })

  it('clears every filter from the menu, keeping the search', async () => {
    renderSearch({ text: 'luz', kind: 'expense', status: 'paid', from: '2026-12-01' })
    expect(screen.queryByRole('button', { name: /^Remover filtro/ })).not.toBeInTheDocument()
    await openFilters()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Limpar filtros' }))
    expect(remembered()).toEqual({ ...EMPTY_SEARCH_QUERY, text: 'luz' })
  })

  it('picks a quick period and resets the filters from the menu', async () => {
    renderSearch({ budgetGroup: 'comfort' })
    await pick('Período', 'Este ano')
    expect(remembered().from).toMatch(/^\d{4}-01-01$/)
    await openFilters()
    expect(screen.getByRole('menuitem', { name: /^Período\s*Este ano/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Limpar filtros' }))
    expect(remembered()).toEqual(EMPTY_SEARCH_QUERY)
  })

  it('clears every filter from the filtered-empty state', async () => {
    renderSearch({ text: 'inexistente' })
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(remembered()).toEqual(EMPTY_SEARCH_QUERY)
  })

  it('tells nothing matched apart from an empty ledger', () => {
    const { unmount } = renderSearch({ text: 'inexistente' })
    expect(screen.getByText('Nenhuma transação corresponde a esses filtros.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Limpar filtros' })).toBeInTheDocument()
    unmount()
    renderSearch({}, { ...sampleData(), entries: [] })
    expect(screen.getByText('Nenhuma transação ainda')).toBeInTheDocument()
  })

  it('suggests the first kinds to create on an empty ledger', async () => {
    renderSearch({}, { ...sampleData(), entries: [] })
    await userEvent.click(screen.getByRole('button', { name: /Transferência/ }))
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
  })

  it('points to account creation when the space has no account', () => {
    renderSearch({}, { ...sampleData(), entries: [], accounts: [] })
    expect(screen.getByText('Nenhuma conta ainda')).toBeInTheDocument()
    // Nothing to total and nowhere to post yet.
    expect(screen.queryByText(/transações$/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Nova conta' })).toHaveAttribute(
      'href',
      '#configuracoes/contas',
    )
  })
})
