import { markPaidAction, unmarkPaidAction } from '@/features/ledger/adapters/actions/payments'
import { DEFAULT_CALENDAR_PREFS } from '@/features/ledger/core/calendar-prefs'
import { makeEntry } from '@/features/ledger/core/fixtures'
import type { LedgerData } from '@/features/ledger/core/view'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CalendarView } from './calendar-view'
import { LedgerShell } from './ledger-shell'
import { IDS, sampleData, sampleRefs, windowOf } from './test-fixtures'
import { editingSheet, readingSheet } from './test-sheet'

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

function renderAt(params: string, data = sampleData()) {
  history.replaceState(null, '', `/transacoes?${params}`)
  return render(
    <LedgerShell refs={sampleRefs()}>
      <CalendarView data={data} today={TODAY} prefs={DEFAULT_CALENDAR_PREFS} />
    </LedgerShell>,
  )
}

const renderSearch = (text = '', data?: LedgerData) =>
  renderAt(new URLSearchParams({ q: text }).toString(), data)

const field = () => screen.getByRole('searchbox', { name: 'Buscar transações' })
const list = () => screen.getByRole('group', { name: 'Dias' })
/** The transactions listed, in order. */
const rows = () => within(list()).getAllByTitle(/R\$/)
const days = () =>
  within(list())
    .getAllByRole('region')
    .map((day) => day.getAttribute('aria-label'))

beforeEach(() => {
  history.replaceState(null, '', '/transacoes')
  // jsdom has no scrolling.
  HTMLElement.prototype.scrollTo = () => {}
  // The database never answers here: the loaded ledger alone must do.
  vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('the search over the calendar', () => {
  it('leaves only the field and what it finds, and gives the view back as it was', async () => {
    renderAt('modo=semana&data=2026-12-10&tipo=income')
    await userEvent.click(screen.getByRole('button', { name: 'Buscar transações' }))
    expect(field()).toHaveFocus()
    expect(screen.queryByRole('radiogroup', { name: 'Visualização' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Filtros/ })).not.toBeInTheDocument()
    // The calendar shows only income; the search looks everywhere.
    await userEvent.type(field(), 'luz{Enter}')
    expect(rows().length).toBeGreaterThan(0)
    expect(rows().every((row) => row.textContent.includes('Luz'))).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Fechar busca' }))
    expect(location.search).toBe('?modo=semana&data=2026-12-10&tipo=income')
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('opens with /, closes with Esc from anywhere, and leaves the shortcuts of the calendar out', () => {
    renderAt('')
    fireEvent.keyDown(document.body, { key: '/' })
    fireEvent.keyDown(document.body, { key: 'd' })
    expect(field()).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(location.pathname + location.search).toBe('/transacoes')
  })

  it('lists every transaction until something is typed', () => {
    renderSearch()
    expect(rows().length).toBeGreaterThan(10)
  })

  it('finds every past one and all that is to come', () => {
    renderSearch('luz')
    const ahead = days().filter((day) => day?.includes('de 2027'))
    expect(ahead).toHaveLength(12)
    expect(days().length).toBeGreaterThan(ahead.length)
    // It repeats with no end: the list goes on without a scroll.
    expect(days().some((day) => day?.includes('de 2028'))).toBe(true)
    // How many there are is not said.
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('tells who was on the other side, which may be what matched', () => {
    const data = sampleData()
    const pix = (over: object) => ({
      ...data,
      entries: data.entries.map((e) => (e.id === IDS.once ? { ...e, fromBank: true, ...over } : e)),
    })
    const { unmount } = renderSearch('maria', pix({ counterpartyName: 'Maria da Silva' }))
    expect(rows()[0]).toHaveTextContent('Maria da Silva')
    unmount()
    renderSearch('123.456.789-09', pix({ counterpartyDocument: '123.456.789-09' }))
    expect(rows()[0]).toHaveTextContent('CPF 123.456.789-09')
  })

  it('says when nothing has the text', () => {
    renderSearch('inexistente')
    expect(screen.getByText('Nenhuma transação com “inexistente”.')).toBeInTheDocument()
  })

  it('opens an occurrence in the sheet', async () => {
    renderSearch('nubank')
    await userEvent.click(rows()[0]!)
    expect(await readingSheet()).toBeInTheDocument()
  })

  it('marks paid in the sheet, and puts it back when that fails', async () => {
    vi.mocked(markPaidAction).mockResolvedValueOnce({ ok: false, error: 'Falhou.' })
    renderSearch('luz')
    await userEvent.click(rows()[0]!)
    const paid = within(await editingSheet()).getByRole('switch', { name: 'Pago' })
    await userEvent.click(paid)
    await vi.waitFor(() => expect(paid).not.toBeChecked())
    await userEvent.click(paid)
    await vi.waitFor(() => expect(paid).toBeChecked())
    await userEvent.click(paid)
    await vi.waitFor(() => expect(unmarkPaidAction).toHaveBeenCalled())
    expect(paid).not.toBeChecked()
  })
})

describe('the search with older months still on the server', () => {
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
  const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })

  const isSearch = (url: string) => url === '/api/ledger/search'
  /** The search answered with `found`; the older months never arrive. */
  const answer = (found: Partial<LedgerData> & { text?: string }) =>
    fetchMock.mockImplementation((url) =>
      isSearch(url)
        ? Promise.resolve(
            Response.json({ overrides: [], payments: [], connectedAccountIds: [], ...found }),
          )
        : new Promise<Response>(() => {}),
    )

  it('finds an old one in the database, without the months in between', async () => {
    answer({ entries: whole().entries.slice(0, 1) })
    renderSearch('geladeira', windowOf(whole(), '2026-10'))
    expect(screen.getByText('Buscando em todas as transações…')).toBeInTheDocument()
    expect(screen.queryByText(/^Nenhuma transação/)).not.toBeInTheDocument()
    expect(await screen.findByTitle(/R\$/)).toBeInTheDocument()
    expect(screen.queryByText('Buscando em todas as transações…')).not.toBeInTheDocument()
    expect(rows()).toHaveLength(1)
    const [, init] = fetchMock.mock.calls.find(([url]) => isSearch(url)) ?? []
    expect(init?.method).toBe('POST')
    // No filter and no period go along.
    expect(init?.body).toEqual(new URLSearchParams('q=geladeira'))
  })

  it('shows what the nearest word finds, and says so', async () => {
    answer({ entries: whole().entries.slice(0, 1), text: 'geladeira' })
    renderSearch('geladeyra', windowOf(whole(), '2026-10'))
    expect(
      await screen.findByText('Nada com “geladeyra”. Mostrando “geladeira”.'),
    ).toBeInTheDocument()
    expect(rows()).toHaveLength(1)
  })

  it('never asks the database with nothing typed', () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => {}))
    renderSearch('', windowOf(whole(), '2026-10'))
    expect(screen.getByText('Carregando as mais antigas…')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => isSearch(url))).toBe(false)
  })

  it('says so and tries again when nothing answers', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }))
    renderSearch('geladeira', windowOf(whole(), '2026-10'))
    expect(await screen.findByText(/Não deu para carregar/)).toBeInTheDocument()
    const tries = fetchMock.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(tries))
  })
})
