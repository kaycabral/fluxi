import type { AssetMark } from '@/features/assets/core/assets'
import {
  changeDayAction,
  createEntryAction,
  deleteEntryAction,
} from '@/features/ledger/adapters/actions/entries'
import { markPaidAction, unmarkPaidAction } from '@/features/ledger/adapters/actions/payments'
import {
  CALENDAR_PREFS_COOKIE,
  DEFAULT_CALENDAR_PREFS,
  parseCalendarPrefs,
  type CalendarPrefs,
} from '@/features/ledger/core/calendar-prefs'
import { VIEW_SLUGS, type CalendarViewMode } from '@/features/ledger/core/calendar-views'
import { makeEntry } from '@/features/ledger/core/fixtures'
import { EMPTY_SEARCH_QUERY, searchParamsOf, type SearchQuery } from '@/features/ledger/core/search'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CalendarView } from './calendar-view'
import { useCalendar } from './calendar/context'
import { chipCapacity } from './calendar/month-grid'
import { LEDGER_FRESH_MS } from './calendar/use-fresh-ledger'
import { LedgerShell } from './ledger-shell'
import { blockOf, IDS, sampleData, sampleRefs, windowOf } from './test-fixtures'
import { readingSheet } from './test-sheet'

const push = vi.fn<(href: string, options?: unknown) => void>()
const refresh = vi.fn<() => void>()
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
// The App Router's link needs Next's bundler; outside it `next/link` is the
// Pages one, which ignores clicks here. Same contract: `onNavigate` may cancel.
vi.mock('next/link', () => ({
  default: ({
    href,
    prefetch: _prefetch,
    onNavigate,
    onClick,
    children,
    ...props
  }: Omit<ComponentProps<'a'>, 'href'> & {
    href: string
    prefetch?: boolean
    onNavigate?: (event: { preventDefault: () => void }) => void
  }) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event)
        event.preventDefault()
        let cancelled = false
        onNavigate?.({ preventDefault: () => (cancelled = true) })
        if (!cancelled) push(href)
      }}
    >
      {children}
    </a>
  ),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push, refresh }),
  useSearchParams: () => new URLSearchParams(location.search),
}))
vi.mock('@/features/ledger/adapters/actions/entries', () => ({
  createEntryAction: vi.fn(),
  updateEntryAction: vi.fn(),
  deleteEntryAction: vi.fn(),
  changeDayAction: vi.fn(),
}))
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: vi.fn(),
  unmarkPaidAction: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

type Options = {
  view?: CalendarViewMode
  date?: string
  query?: Partial<SearchQuery>
  data?: ReturnType<typeof sampleData>
  prefs?: Partial<CalendarPrefs>
  refs?: ReturnType<typeof sampleRefs>
  marks?: AssetMark[]
}

function renderCalendar({
  view = 'month',
  date = '2026-12-15',
  query = {},
  data = sampleData(),
  prefs = {},
  refs = sampleRefs(),
  marks,
}: Options = {}) {
  const filters = searchParamsOf({ ...EMPTY_SEARCH_QUERY, ...query })
  history.replaceState(null, '', `/transacoes?modo=${VIEW_SLUGS[view]}&data=${date}&${filters}`)
  return render(
    <LedgerShell refs={refs}>
      <CalendarView
        data={data}
        today="2026-12-15"
        prefs={{ ...DEFAULT_CALENDAR_PREFS, view, ...prefs }}
        marks={marks}
      />
    </LedgerShell>,
  )
}

/** Where the calendar is: it moves on the client, never through the router. */
const url = () => location.pathname + location.search
const title = () => screen.getByRole('heading', { level: 1 })
const savedPrefs = () => {
  const cookie = document.cookie.split('; ').find((c) => c.startsWith(`${CALENDAR_PREFS_COOKIE}=`))
  return parseCalendarPrefs(decodeURIComponent(cookie?.split('=')[1] ?? ''))
}

/** A day of the month grid or of the column views, by its number in December 2026. */
const dayGroup = (day: number) =>
  screen.getByRole('group', { name: new RegExp(`, ${day} de dezembro(,|$)`) })

/** The button under a day's entries: a click on any empty spot of the day. */
const emptyPartOf = (day: number) =>
  within(dayGroup(day)).getByRole('button', { name: /^Criar transação em/ })

beforeEach(() => {
  // jsdom scrolls nothing.
  HTMLElement.prototype.scrollTo = function scrollTo(
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    if (typeof options === 'object') this.scrollTop = options.top ?? 0
  }
  vi.mocked(createEntryAction).mockResolvedValue({ ok: true })
  vi.mocked(deleteEntryAction).mockResolvedValue({ ok: true })
  vi.mocked(changeDayAction).mockResolvedValue({ ok: true })
  vi.mocked(markPaidAction).mockResolvedValue({ ok: true })
  vi.mocked(unmarkPaidAction).mockResolvedValue({ ok: true })
})
afterEach(() => {
  // Whatever a test did, the calendar never asked the server for a page.
  expect(push).not.toHaveBeenCalled()
  vi.clearAllMocks()
  document.cookie = `${CALENDAR_PREFS_COOKIE}=; Path=/; Max-Age=0`
})

describe('chipCapacity', () => {
  it('fits the chips under the day header, at least one line; everything until measured', () => {
    expect(chipCapacity(null)).toBe(Number.POSITIVE_INFINITY)
    expect(chipCapacity(0)).toBe(Number.POSITIVE_INFINITY)
    expect(chipCapacity(140)).toBe(5)
    expect(chipCapacity(20)).toBe(1)
  })
})

describe('useCalendar', () => {
  it('needs the calendar', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    function Orphan() {
      useCalendar()
      return null
    }
    expect(() => render(<Orphan />)).toThrow('useCalendar must be used inside <CalendarView>')
  })
})

describe('CalendarView · month', () => {
  it('shows the full weeks, entries per day and the negative days', () => {
    renderCalendar()
    expect(screen.getByRole('heading', { level: 1, name: 'Dezembro de 2026' })).toBeInTheDocument()
    expect(
      within(dayGroup(3)).getByRole('button', { name: /Avulso.*7\.000,00/ }),
    ).toBeInTheDocument()
    // Day 3 ends at 1200 − 7000 = −5.800,00.
    expect(dayGroup(3)).toHaveAccessibleName(/saldo negativo/)
    expect(within(dayGroup(3)).getByText('-5.800,00')).toBeInTheDocument()
    // Neighbour days fill the first and last weeks; the 1st shows its month.
    expect(
      screen.getByRole('button', { name: /^Criar transação em segunda-feira, 30 de novembro/ }),
    ).toBeInTheDocument()
    // Phones hide the month (CSS): the text is still "1 dez.".
    expect(
      screen.getAllByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '1 dez.'),
    ).not.toHaveLength(0)
    expect(screen.getByRole('button', { name: /terça-feira, 15 de dezembro/ })).toHaveAttribute(
      'aria-current',
      'date',
    )
  })

  it('creates an entry from beside the title', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: 'Nova transação' }))
    expect(await screen.findByRole('dialog', { name: 'Nova transação' })).toBeInTheDocument()
  })

  it('switches day, week and month with the segmented control', async () => {
    renderCalendar()
    const views = screen.getByLabelText('Visualização')
    expect(within(views).getByRole('radio', { name: 'Mês' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await userEvent.click(within(views).getByRole('radio', { name: 'Semana' }))
    expect(url()).toBe('/transacoes?modo=semana&data=2026-12-15')
  })

  it('jumps to a date from the calendar picker', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: 'Ir para a data' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Hoje' }))
    expect(url()).toBe('/transacoes?modo=mes')
    await userEvent.click(screen.getByRole('button', { name: 'Ir para a data' }))
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /20 de dezembro/ }),
    )
    expect(url()).toBe('/transacoes?modo=mes&data=2026-12-20')
  })

  it('links today and the previous/next month, keeping the account', () => {
    renderCalendar({ query: { accounts: [IDS.nucc] } })
    // Today is on screen: "Hoje" goes one view in.
    expect(screen.getByRole('link', { name: 'Hoje' })).toHaveAttribute(
      'href',
      `/transacoes?modo=programacao&conta=${IDS.nucc}`,
    )
    expect(screen.getByRole('link', { name: 'Próximo' })).toHaveAttribute(
      'href',
      `/transacoes?modo=mes&data=2027-01-01&conta=${IDS.nucc}`,
    )
    expect(screen.getByRole('link', { name: 'Anterior' })).toHaveAttribute(
      'href',
      `/transacoes?modo=mes&data=2026-11-01&conta=${IDS.nucc}`,
    )
  })

  it('opens as it was left, on today and in the last view', async () => {
    localStorage.setItem('fluxi:calendario:filtros:u:s', `banco=${IDS.nu}`)
    history.replaceState(null, '', '/transacoes')
    render(
      <LedgerShell refs={sampleRefs()}>
        <CalendarView
          data={sampleData()}
          today="2026-12-15"
          prefs={DEFAULT_CALENDAR_PREFS}
          filtersOwner="u:s"
        />
      </LedgerShell>,
    )
    expect(await screen.findByRole('button', { name: 'Filtros (1)' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Filtros (1)' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Limpar filtros' }))
    expect(localStorage.getItem('fluxi:calendario:filtros:u:s')).toBe('')
    localStorage.clear()
  })

  it('lists only what the filters keep, with the same filters on every link', async () => {
    renderCalendar({ query: { kind: 'income' } })
    expect(
      screen.queryByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hoje' })).toHaveAttribute(
      'href',
      '/transacoes?modo=programacao&tipo=income',
    )
    await userEvent.click(screen.getAllByRole('button', { name: /^Filtros/ })[0] ?? document.body)
    expect(screen.queryByRole('menuitem', { name: /^Período/ })).not.toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /^Banco/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: /^Tipo/ }))
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Saídas' }))
    expect(url()).toBe('/transacoes?modo=mes&data=2026-12-15&tipo=expense')
    await userEvent.click(screen.getAllByRole('button', { name: /^Filtros/ })[0] ?? document.body)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Limpar filtros' }))
    expect(url()).toBe('/transacoes?modo=mes&data=2026-12-15')
  })

  it('moves one month per wheel gesture', () => {
    // One gesture whatever the machine takes: every event at the same instant.
    const now = vi.spyOn(Event.prototype, 'timeStamp', 'get').mockReturnValue(1000)
    renderCalendar()
    // The wheel bubbles from any day up to the grid.
    const body = dayGroup(10)
    fireEvent.wheel(body, { deltaY: 10 })
    expect(title()).toHaveTextContent('Dezembro de 2026')
    fireEvent.wheel(body, { deltaY: 60 })
    expect(url()).toBe('/transacoes?modo=mes&data=2027-01-01')
    expect(title()).toHaveTextContent('Janeiro de 2027')
    fireEvent.wheel(screen.getAllByRole('group')[10] ?? document.body, { deltaY: -200 })
    expect(title()).toHaveTextContent('Janeiro de 2027')
    now.mockRestore()
  })

  it('keeps the month when the wheel is inside a popup or its select list', async () => {
    renderCalendar()
    await userEvent.click(emptyPartOf(10))
    const form = await screen.findByRole('form', { name: 'Criar transação' })
    fireEvent.wheel(form, { deltaY: 200 })
    await userEvent.click(within(form).getByLabelText('Conta'))
    fireEvent.wheel(await screen.findByRole('listbox'), { deltaY: 200 })
    expect(url()).toContain('data=2026-12-15')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('shows "Mais N" when the entries do not fit, with the whole day in a card', async () => {
    const base = sampleData()
    const extra = base.entries.map((entry) =>
      entry.id === IDS.once ? { ...entry, id: 'x1', description: 'Extra', day: 15 } : entry,
    )
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(150)
    renderCalendar({
      data: { ...base, entries: [...base.entries, ...extra.filter((e) => e.id === 'x1')] },
    })
    height.mockRestore()
    // 150px / 5 rows → 30px a day: one line, so the 15th (Luz + Extra) shows "Mais 2".
    await userEvent.click(within(dayGroup(15)).getByRole('button', { name: /^Mais \d$/ }))
    const card = await screen.findByLabelText('Transações de 2026-12-15')
    expect(
      within(card).getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }),
    ).toBeInTheDocument()
    await userEvent.click(within(card).getByRole('button', { name: 'Criar neste dia' }))
    expect(await screen.findByRole('form', { name: 'Criar transação' })).toHaveTextContent(
      'terça-feira, 15 de dezembro',
    )
  })
})

describe('CalendarView · opening a transaction', () => {
  const closeSheet = async () => {
    const sheet = await readingSheet()
    await userEvent.click(within(sheet).getAllByRole('button', { name: 'Fechar' })[0] ?? sheet)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Transação' })).toBeNull())
  }

  it('tells an occurrence in the sheet of the edit', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }))
    const details = await readingSheet()
    expect(details).toHaveTextContent(/terça-feira, 15 de dezembro.*Todo mês/)
    expect(details).toHaveTextContent('-R$ 260,00')
    expect(details).toHaveTextContent('BTG · Conta')
    expect(within(details).getByLabelText('Categoria')).toHaveTextContent('Energia elétrica')
    expect(within(details).getByLabelText('Grupo')).toHaveTextContent('Essencial')
    expect(details).toHaveTextContent('#casa')
    await userEvent.click(within(details).getByRole('button', { name: 'Editar' }))
    expect(await screen.findByRole('dialog', { name: 'Editar transação' })).toBeInTheDocument()
  })

  it.each([
    [{ subscription: true }, 'Assinatura · Todo mês'],
    [{ repeatSource: 'detected' as const }, 'Todo mês · detectada pelo Fluxi'],
    [
      { recurrence: 'none' as const, repeatSource: 'bill' as const },
      'Previsão da fatura pelo que o banco já informou',
    ],
    [{ recurrence: 'none' as const, seriesId: 'net' }, 'Assinatura · Todo mês'],
  ])('says how it repeats: %o', async (patch, label) => {
    const sample = sampleData()
    const entries = sample.entries.map((e) =>
      e.id === IDS.power ? { ...e, startMonth: '2026-12', ...patch } : e,
    )
    renderCalendar({
      data: { ...sample, entries },
      refs: { ...sampleRefs(), series: { net: { ...makeEntry(), subscription: true } } },
    })
    await userEvent.click(screen.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }))
    expect(await readingSheet()).toHaveTextContent(label)
  })

  it('leaves to the bank what is planned on a connected account', async () => {
    const refs = { ...sampleRefs(), connectedAccountIds: sampleRefs().accounts.map((a) => a.id) }
    renderCalendar({ refs, date: '2027-01-10' })
    expect(screen.queryByRole('button', { name: /^Marcar como pago: / })).toBeNull()
    const [salary] = screen
      .getAllByRole('group', { name: / de janeiro/ })
      .flatMap((day) => within(day).queryAllByRole('button', { name: /Salário/ }))
    await userEvent.click(salary ?? document.body)
    const details = await readingSheet()
    expect(within(details).queryByRole('button', { name: /pago|recebido/i })).toBeNull()
  })

  it('keeps on its own day what still waits for the bank', async () => {
    renderCalendar({
      data: {
        ...sampleData(),
        feed: {
          connectedAccountIds: [IDS.cc],
          today: '2026-12-15',
          forecasts: {
            gone: [],
            waiting: [{ entryId: IDS.once, competence: '2026-12', month: '2026-12' }],
          },
        },
      },
    })
    const chip = screen.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Avulso/ })
    const itsDay = screen.getByRole('group', { name: /(^|\D)3 de dezembro/ })
    expect(within(itsDay).getByRole('button', { name: /^(?!Marcar|Desmarcar).*Avulso/ })).toBe(chip)
    await userEvent.click(chip)
    const details = await readingSheet()
    expect(details).toHaveTextContent('quinta-feira, 3 de dezembro')
    expect(details).not.toHaveTextContent('Aguardando o banco')
  })

  it('says what is still to be received', async () => {
    renderCalendar({ date: '2027-01-10' })
    const january = screen
      .getAllByRole('group', { name: / de janeiro/ })
      .flatMap((day) => within(day).queryAllByRole('button', { name: /Salário/ }))
    await userEvent.click(january[0] ?? document.body)
    const details = await readingSheet()
    expect(details).toHaveTextContent('Marque quando receber.')
    expect(details).toHaveTextContent(/\+R\$ /)
  })

  it('toggles paid from the quick toggle beside an event', async () => {
    renderCalendar({ view: 'schedule' })
    const [toggle] = screen.getAllByRole('button', { name: /^Marcar como pago: / })
    await userEvent.click(toggle ?? document.body)
    await waitFor(() => expect(markPaidAction).toHaveBeenCalled())
  })

  it('marks an occurrence paid and unmarks a paid one', async () => {
    renderCalendar({
      data: sampleData({
        payments: [{ entryId: IDS.transfer, month: '2026-12', paidOn: '2026-12-06' }],
      }),
    })
    await userEvent.click(screen.getByRole('button', { name: /Avulso/ }))
    const avulso = await readingSheet()
    expect(avulso).toHaveTextContent('Atrasada')
    await userEvent.click(within(avulso).getByRole('switch', { name: 'Pago' }))
    await waitFor(() =>
      expect(markPaidAction).toHaveBeenCalledWith({ entryId: IDS.once, month: '2026-12' }),
    )
    await closeSheet()

    const transfer = screen.getByRole('button', { name: /Para o Nubank/ })
    expect(transfer).toHaveClass('opacity-50')
    await userEvent.click(transfer)
    const paid = await readingSheet()
    expect(paid).toHaveTextContent('Em 06/12.')
    expect(paid).toHaveTextContent(/BTG · Conta.*Nubank · Conta Nu/)
    await userEvent.click(within(paid).getByRole('switch', { name: 'Pago' }))
    await waitFor(() => expect(unmarkPaidAction).toHaveBeenCalledOnce())
  })

  it('keeps a bank entry paid, undeletable and in place', async () => {
    const data = sampleData({
      payments: [{ entryId: IDS.once, month: '2026-12', paidOn: '2026-12-03' }],
    })
    renderCalendar({
      data: {
        ...data,
        entries: data.entries.map((e) =>
          e.id === IDS.once
            ? {
                ...e,
                fromBank: true,
                merchantName: 'Padaria Veneza',
                occurredAt: '2026-12-03T17:32:00.000Z',
              }
            : e,
        ),
      },
    })
    const chip = screen.getByRole('button', { name: /Avulso/ })
    expect(chip).not.toHaveAttribute('draggable', 'true')
    await userEvent.click(chip)
    const popup = await readingSheet()
    expect(chip).toHaveAttribute('title', expect.stringContaining('Avulso · Padaria Veneza'))
    expect(popup).toHaveTextContent('Padaria Veneza')
    expect(popup).toHaveTextContent('quinta-feira, 3 de dezembro às 14:32')
    expect(within(popup).queryByRole('button', { name: 'Excluir' })).toBeNull()
  })

  it('reports a refused payment', async () => {
    vi.mocked(markPaidAction).mockResolvedValue({ ok: false, error: 'Não deu.' })
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: /Avulso/ }))
    await userEvent.click(within(await readingSheet()).getByRole('switch', { name: 'Pago' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não deu.'))
  })

  it('deletes a one-off entry right away and asks the scope of a recurring one', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: /Avulso/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir' }))
    await waitFor(() =>
      expect(deleteEntryAction).toHaveBeenCalledWith({
        entryId: IDS.once,
        month: null,
        scope: 'all',
      }),
    )
    expect(toast.success).toHaveBeenCalledWith('Transação excluída.')

    await userEvent.click(screen.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }))
    await userEvent.click(
      within(await readingSheet()).getByRole('button', {
        name: 'Excluir',
      }),
    )
    const dialog = await screen.findByRole('dialog', { name: /Excluir/ })
    await userEvent.click(within(dialog).getByRole('radio', { name: /Só este mês/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: /Excluir/ }))
    await waitFor(() =>
      expect(deleteEntryAction).toHaveBeenLastCalledWith({
        entryId: IDS.power,
        month: '2026-12',
        scope: 'one',
      }),
    )
  })

  it('keeps the sheet open with a refused delete, and does nothing when the scope is cancelled', async () => {
    vi.mocked(deleteEntryAction).mockResolvedValue({ ok: false, error: 'Não encontrado.' })
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: /Avulso/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não encontrado.')
    await closeSheet()

    await userEvent.click(screen.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }))
    await userEvent.click(
      within(await readingSheet()).getByRole('button', {
        name: 'Excluir',
      }),
    )
    const dialog = await screen.findByRole('dialog', { name: /Excluir/ })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(deleteEntryAction).toHaveBeenCalledOnce()
  })
})

describe('CalendarView · quick add', () => {
  it('opens in a column view from a click or from the keyboard', async () => {
    renderCalendar({ view: 'day', date: '2026-12-10' })
    await userEvent.click(emptyPartOf(10))
    expect(await screen.findByRole('form', { name: 'Criar transação' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('form', { name: 'Criar transação' })).not.toBeInTheDocument(),
    )
    emptyPartOf(10).focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('form', { name: 'Criar transação' })).toBeInTheDocument()
  })

  it('opens on a click in an empty part of a day and creates an entry there', async () => {
    renderCalendar()
    await userEvent.click(emptyPartOf(10))
    const form = await screen.findByRole('form', { name: 'Criar transação' })
    expect(form).toHaveTextContent('quinta-feira, 10 de dezembro')
    expect(within(form).getByLabelText('Descrição')).toHaveFocus()
    // The day shows a placeholder while the quick add is open.
    expect(within(dayGroup(10)).getByText('(Sem descrição)')).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Descrição'), 'Padaria')
    await userEvent.click(within(form).getByRole('switch', { name: 'Repete' }))
    expect(within(form).getByText('Mensal no dia 10. Próxima em 10/01/2027.')).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Valor'), '42,90{Enter}')
    await waitFor(() => expect(createEntryAction).toHaveBeenCalledOnce())
    expect(vi.mocked(createEntryAction).mock.calls[0]?.[0]).toMatchObject({
      fields: {
        kind: 'expense',
        amountCents: -4290,
        description: 'Padaria',
        accountId: IDS.cc,
        startMonth: '2026-12',
        day: 10,
        recurrence: 'monthly',
        budgetGroup: null,
      },
    })
    await waitFor(() =>
      expect(screen.queryByRole('form', { name: 'Criar transação' })).not.toBeInTheDocument(),
    )
  })

  it('shows what is missing and the error the server returns', async () => {
    vi.mocked(createEntryAction).mockResolvedValue({ ok: false, error: 'Conta não encontrada.' })
    renderCalendar()
    await userEvent.click(emptyPartOf(10))
    const form = await screen.findByRole('form', { name: 'Criar transação' })
    await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Informe o valor.')
    await userEvent.type(within(form).getByLabelText('Valor'), '10')
    await userEvent.type(within(form).getByLabelText('Descrição'), 'Café{Enter}')
    expect(await within(form).findByRole('alert')).toHaveTextContent('Conta não encontrada.')
    await userEvent.click(within(form).getByRole('button', { name: 'Fechar' }))
    await waitFor(() =>
      expect(screen.queryByRole('form', { name: 'Criar transação' })).not.toBeInTheDocument(),
    )
  })

  it('"Mais opções" carries what was typed to the full sheet', async () => {
    renderCalendar()
    await userEvent.click(emptyPartOf(10))
    const form = await screen.findByRole('form', { name: 'Criar transação' })
    await userEvent.click(within(form).getByRole('radio', { name: 'Entrada' }))
    await userEvent.type(within(form).getByLabelText('Valor'), '10000')
    await userEvent.click(within(form).getByRole('button', { name: 'Mais opções' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByLabelText('Data')).toHaveValue('10/12/2026')
    expect(within(sheet).getByLabelText('Valor')).toHaveValue('100,00')
    expect(within(sheet).getByRole('radio', { name: 'Entrada' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })
})

describe('CalendarView · drag to another day', () => {
  const transfer = () => ({ setData: vi.fn(), effectAllowed: '', dropEffect: '' })
  function drag(chip: HTMLElement, day: number) {
    const target = dayGroup(day)
    const dataTransfer = transfer()
    fireEvent.dragStart(chip, { dataTransfer })
    fireEvent.dragOver(target, { dataTransfer })
    fireEvent.drop(target, { dataTransfer })
    return target
  }

  it('moves a one-off entry right away, showing it there until the server answers', async () => {
    vi.mocked(changeDayAction).mockReturnValue(new Promise(() => undefined))
    renderCalendar()
    const target = drag(screen.getByRole('button', { name: /Avulso/ }), 10)
    await waitFor(() =>
      expect(changeDayAction).toHaveBeenCalledWith({
        entryId: IDS.once,
        month: '2026-12',
        day: 10,
        scope: null,
      }),
    )
    expect(within(target).getByRole('button', { name: /Avulso/ })).toBeInTheDocument()
  })

  it('asks the scope of a recurring entry and reports a refused move', async () => {
    vi.mocked(changeDayAction).mockResolvedValue({ ok: false, error: 'Não deu.' })
    renderCalendar()
    drag(screen.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }), 20)
    const dialog = await screen.findByRole('dialog', { name: 'Aplicar a mudança em…' })
    expect(dialog).toHaveTextContent('Luz em dez/26: dia 15 → 20')
    await userEvent.click(within(dialog).getByRole('radio', { name: /Só este mês/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não deu.'))
  })

  it('ignores drops on the same day, on another month and cancelled scopes', async () => {
    renderCalendar()
    drag(screen.getByRole('button', { name: /Avulso/ }), 3)
    const chip = screen.getByRole('button', { name: /Avulso/ })
    fireEvent.dragStart(chip, { dataTransfer: transfer() })
    const november = screen.getByRole('group', { name: /30 de novembro/ })
    fireEvent.dragOver(november, { dataTransfer: transfer() })
    fireEvent.drop(november, { dataTransfer: transfer() })
    fireEvent.dragEnd(chip)
    drag(screen.getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }), 20)
    const dialog = await screen.findByRole('dialog', { name: 'Aplicar a mudança em…' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(changeDayAction).not.toHaveBeenCalled()
  })
})

describe('CalendarView · moving on the client', () => {
  it('turns the page on the spot, and back and forward return to where it was', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('link', { name: 'Próximo' }))
    expect(title()).toHaveTextContent('Janeiro de 2027')
    expect(url()).toBe('/transacoes?modo=mes&data=2027-01-01')
    await userEvent.click(screen.getByRole('link', { name: 'Próximo' }))
    expect(title()).toHaveTextContent('Fevereiro de 2027')
    act(() => history.back())
    await waitFor(() => expect(title()).toHaveTextContent('Janeiro de 2027'))
    act(() => history.back())
    await waitFor(() => expect(title()).toHaveTextContent('Dezembro de 2026'))
  })

  it('turns the page while a payment is still being saved', async () => {
    vi.mocked(markPaidAction).mockReturnValue(new Promise(() => undefined))
    renderCalendar({ view: 'schedule' })
    const [toggle] = screen.getAllByRole('button', { name: /^Marcar como pago: / })
    await userEvent.click(toggle ?? document.body)
    expect(markPaidAction).toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'm' })
    fireEvent.keyDown(window, { key: 'j' })
    expect(title()).toHaveTextContent('Janeiro de 2027')
  })

  it('reloads an old ledger in the background, once, when moving or coming back to the tab', () => {
    vi.useFakeTimers()
    try {
      renderCalendar()
      fireEvent.keyDown(window, { key: 'j' })
      fireEvent(document, new Event('visibilitychange'))
      expect(refresh).not.toHaveBeenCalled()
      vi.advanceTimersByTime(LEDGER_FRESH_MS)
      // Leaving the tab asks for nothing.
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      fireEvent(document, new Event('visibilitychange'))
      expect(refresh).not.toHaveBeenCalled()
      visibility.mockRestore()
      fireEvent(document, new Event('visibilitychange'))
      fireEvent.keyDown(window, { key: 'j' })
      expect(refresh).toHaveBeenCalledOnce()
      vi.advanceTimersByTime(LEDGER_FRESH_MS)
      fireEvent.keyDown(window, { key: 'k' })
      expect(refresh).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('CalendarView · views and preferences', () => {
  it('switches the view from the menu and remembers it', async () => {
    renderCalendar()
    await userEvent.click(screen.getByRole('button', { name: 'Visualização: Mês' }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Semana/ }))
    expect(url()).toBe('/transacoes?modo=semana&data=2026-12-15')
    expect(savedPrefs()).toEqual({ ...DEFAULT_CALENDAR_PREFS, view: 'week' })
    expect(screen.getAllByRole('group')).toHaveLength(7)
  })

  it('hides weekends', async () => {
    renderCalendar()
    expect(screen.getByText('Dom.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Visualização: Mês' }))
    await userEvent.click(
      await screen.findByRole('menuitemcheckbox', { name: 'Mostrar fins de semana' }),
    )
    expect(screen.queryByText('Dom.')).not.toBeInTheDocument()
    expect(savedPrefs()).toEqual({
      view: 'month',
      weekends: false,
      monthLayout: 'list',
      dayView: 'day',
    })
  })

  it("answers Google Calendar's shortcuts, not while typing", () => {
    renderCalendar()
    fireEvent.keyDown(window, { key: 'w' })
    expect(url()).toBe('/transacoes?modo=semana&data=2026-12-15')
    // The week is chosen by hand: "Hoje" stays in it.
    fireEvent.keyDown(window, { key: 't' })
    expect(url()).toBe('/transacoes?modo=semana')
    fireEvent.keyDown(window, { key: 'm' })
    fireEvent.keyDown(window, { key: 'j' })
    expect(url()).toBe('/transacoes?modo=mes&data=2027-01-01')
    fireEvent.keyDown(window, { key: 'k' })
    expect(url()).toBe('/transacoes?modo=mes&data=2026-12-01')
    fireEvent.keyDown(window, { key: 'q' })
    fireEvent.keyDown(window, { key: 'm', ctrlKey: true })
    const input = document.createElement('input')
    document.body.append(input)
    fireEvent.keyDown(input, { key: 'd' })
    input.remove()
    expect(url()).toBe('/transacoes?modo=mes&data=2026-12-01')
  })

  it('lays out the week as day columns, with the quick add on each', async () => {
    renderCalendar({ view: 'week', date: '2026-12-15', prefs: { weekends: false } })
    expect(screen.getByRole('heading', { level: 1, name: 'Dezembro de 2026' })).toBeInTheDocument()
    expect(screen.queryByText('Dom.')).not.toBeInTheDocument()
    expect(
      within(dayGroup(15)).getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }),
    ).toBeInTheDocument()
    expect(screen.getByText('15')).toHaveAttribute('aria-current', 'date')
    await userEvent.click(emptyPartOf(16))
    expect(await screen.findByRole('form', { name: 'Criar transação' })).toHaveTextContent(
      'quarta-feira, 16 de dezembro',
    )
  })

  it('shows one day or four, and drags between their columns', async () => {
    const { unmount } = renderCalendar({ view: 'day', date: '2026-12-03' })
    expect(
      screen.getByRole('heading', { level: 1, name: '3 de dezembro de 2026' }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('group')).toHaveLength(1)
    unmount()
    renderCalendar({ view: 'four_days', date: '2026-12-03' })
    expect(screen.getAllByRole('group')).toHaveLength(4)
    // Something else dragged over it (a file, a link) is not a transaction.
    fireEvent.dragOver(dayGroup(5), { dataTransfer: {} })
    fireEvent.drop(dayGroup(5), { dataTransfer: {} })
    expect(changeDayAction).not.toHaveBeenCalled()
    const chip = screen.getByRole('button', { name: /Avulso/ })
    fireEvent.dragStart(chip, { dataTransfer: { setData: vi.fn() } })
    fireEvent.dragOver(dayGroup(5), { dataTransfer: {} })
    fireEvent.dragLeave(dayGroup(5))
    fireEvent.drop(dayGroup(5), { dataTransfer: {} })
    await waitFor(() =>
      expect(changeDayAction).toHaveBeenCalledWith(
        expect.objectContaining({ entryId: IDS.once, day: 5 }),
      ),
    )
  })

  it('shows the year as mini months; a day opens its list and creates in the sheet', async () => {
    renderCalendar({ view: 'year' })
    expect(screen.getByRole('heading', { level: 1, name: '2026' })).toBeInTheDocument()
    // The segmented control (day, week, month) selects nothing in the year.
    expect(
      within(screen.getByLabelText('Visualização')).queryByRole('radio', { checked: true }),
    ).toBeNull()
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(12)
    const december = screen.getByRole('region', { name: 'Dezembro' })
    await userEvent.click(
      within(december).getByRole('button', { name: 'quinta-feira, 3 de dezembro' }),
    )
    const card = await screen.findByLabelText('Transações de 2026-12-03')
    expect(card).toHaveTextContent('Saldo no fim do dia: -5.800,00')
    await userEvent.click(within(card).getByRole('button', { name: 'Criar neste dia' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByLabelText('Data')).toHaveValue('03/12/2026')
  })

  it("shows each month's end balance next to its name in the year", () => {
    renderCalendar({ view: 'year' })
    const december = screen.getByRole('region', { name: 'Dezembro' })
    const balance = within(december).getByLabelText('Saldo no fim de Dezembro')
    expect(balance).toHaveTextContent('-3.560,00')
    // The year, beside its title, ends as its last month does.
    expect(screen.getByLabelText('Saldo no fim de 2026')).toHaveTextContent(/^-3\.560,00$/)
    // An amount is neutral, told by its sign; the red is on the days below zero.
    expect(balance).not.toHaveClass('text-destructive')
    const day = (name: RegExp) => within(december).getByRole('button', { name })
    expect(within(day(/, 3 de dezembro/)).getByText('3')).toHaveClass('text-destructive')
    // The circle of today holds the number alone, never the colors under it.
    const today = within(day(/, 15 de dezembro/)).getByText('15')
    expect(today).toHaveClass('bg-destructive')
    expect(today.innerHTML).toBe('15')
    // A day with entries tells the colors of their budget groups, as the phone's month.
    const dots = (name: RegExp) => day(name).innerHTML.match(/group-dots/g)?.length ?? 0
    expect(dots(/, 3 de dezembro/)).toBe(1)
    expect(dots(/, 31 de dezembro/)).toBe(0)
    // Before the first movement the balance is not known: no extrapolated value.
    expect(
      within(screen.getByRole('region', { name: 'Janeiro' })).queryByLabelText(
        'Saldo no fim de Janeiro',
      ),
    ).toBeNull()
  })

  it('focuses the date in the year, like Google Calendar', () => {
    renderCalendar({ view: 'year', date: '2026-03-10' })
    const march = screen.getByRole('region', { name: 'Março' })
    expect(within(march).getByRole('button', { name: 'terça-feira, 10 de março' })).toHaveFocus()
  })

  it('goes from the year to the month and the schedule with each Hoje or T', async () => {
    renderCalendar({ view: 'year', date: '2025-03-10' })
    const today = () => userEvent.click(screen.getByRole('link', { name: 'Hoje' }))
    // Another year: today comes back first.
    await today()
    expect(url()).toBe('/transacoes?modo=ano')
    await today()
    expect(url()).toBe('/transacoes?modo=mes')
    await userEvent.keyboard('t')
    expect(url()).toBe('/transacoes?modo=programacao')
    await today()
    expect(url()).toBe('/transacoes?modo=programacao')
  })

  it('brings today back with Hoje from another year', async () => {
    renderCalendar({ view: 'year', date: '2025-03-10' })
    await userEvent.click(screen.getByRole('link', { name: 'Hoje' }))
    expect(title()).toHaveTextContent('2026')
    expect(
      within(screen.getByRole('region', { name: 'Dezembro' })).getByRole('button', {
        name: 'terça-feira, 15 de dezembro',
      }),
    ).toHaveFocus()
  })

  it('says when a day of the year has nothing', async () => {
    renderCalendar({ view: 'year' })
    const july = screen.getByRole('region', { name: 'Julho' })
    await userEvent.click(within(july).getByRole('button', { name: 'quarta-feira, 1 de julho' }))
    expect(await screen.findByText('Nada neste dia.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(screen.queryByText('Nada neste dia.')).not.toBeInTheDocument())
  })

  it('scrolls the schedule day by day around the date, without a link to see more', async () => {
    renderCalendar({ view: 'schedule', date: '2026-12-10' })
    expect(title()).toHaveTextContent('Dezembro de 2026')
    const day = screen.getByRole('region', { name: 'Terça-feira, 15 de dezembro' })
    expect(day).toHaveTextContent(/^15Dez., ter\./)
    // What came before is right above.
    expect(screen.getByText('Avulso')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ver mais' })).not.toBeInTheDocument()
    await userEvent.click(within(day).getByRole('button', { name: /^(?!Marcar|Desmarcar).*Luz/ }))
    expect(await readingSheet()).toHaveTextContent('Luz')
  })

  it('follows the schedule with the title, and the URL once it stops', async () => {
    renderCalendar({ view: 'schedule', date: '2026-12-10' })
    const list = screen.getByRole('group', { name: 'Dias' })
    list.scrollTop += 3000
    fireEvent.scroll(list)
    expect(title()).not.toHaveTextContent('Dezembro de 2026')
    await waitFor(() => expect(url()).not.toContain('2026-12-10'))
    await userEvent.click(screen.getByRole('link', { name: 'Hoje' }))
    expect(title()).toHaveTextContent('Dezembro de 2026')
  })

  it('puts what the bank timed on its hour, the same hours for every column', () => {
    const [entry] = sampleData().entries
    if (entry === undefined) throw new Error('fixture without entries')
    const at = (id: string, day: number, occurredAt: string | null) => ({
      ...entry,
      id,
      description: id,
      recurrence: 'none' as const,
      startMonth: '2026-12',
      endMonth: null,
      day,
      occurredAt,
    })
    const entries = [
      at('Café', 14, '2026-12-14T12:15:00.000Z'),
      at('Jantar', 15, '2026-12-15T14:40:00.000Z'),
      at('Aluguel', 15, null),
    ]
    renderCalendar({ view: 'week', data: sampleData({ entries }) })
    expect(screen.getAllByText(/^\d\d:00$/).map((hour) => hour.textContent)).toEqual([
      '09:00',
      '10:00',
      '11:00',
    ])
    expect(within(dayGroup(14)).getByRole('button', { name: /Café/ })).toBeInTheDocument()
    expect(
      within(dayGroup(15)).getAllByRole('button', { name: /Aluguel|Jantar/ })[0],
    ).toHaveTextContent('Aluguel')
  })

  it('says so when the schedule has nothing', () => {
    renderCalendar({ view: 'schedule', data: sampleData({ entries: [] }) })
    expect(screen.getByText('Nenhuma transação.')).toBeInTheDocument()
  })
})

describe('CalendarView · older months', () => {
  const whole = sampleData()
  const fetchMock = vi.fn<(url: string) => Promise<Response>>()
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reads them behind the screen: moving there shows them at once', async () => {
    fetchMock.mockImplementation((url) => {
      const params = new URL(url, 'http://x').searchParams
      return Promise.resolve(
        Response.json(blockOf(whole, params.get('from') ?? '', params.get('before') ?? '')),
      )
    })
    renderCalendar({ data: windowOf(whole, '2026-11') })
    expect(screen.queryByText('Carregando valores…')).not.toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    await userEvent.click(screen.getByRole('link', { name: 'Anterior' }))
    await userEvent.click(screen.getByRole('link', { name: 'Anterior' }))
    expect(title()).toHaveTextContent('Outubro de 2026')
    expect(await screen.findAllByText('Luz')).not.toHaveLength(0)
    expect(screen.queryByText('Carregando valores…')).not.toBeInTheDocument()
  })

  it('draws the days and says the values are coming, or that they did not', async () => {
    let answer: (response: Response) => void = () => undefined
    fetchMock.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    renderCalendar({ data: windowOf(whole, '2026-12'), date: '2026-10-10' })
    expect(screen.getByText('Carregando valores…')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /, 10 de outubro/ })).toBeInTheDocument()
    expect(screen.queryByText('Luz')).not.toBeInTheDocument()
    act(() => answer(new Response(null, { status: 503 })))
    await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    act(() => answer(Response.json(blockOf(whole, '2026-09', '2026-12'))))
    expect(await screen.findAllByText('Luz')).not.toHaveLength(0)
  })

  it('does not call a schedule empty while it is loading', () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined))
    const data = windowOf(sampleData({ entries: whole.entries.slice(1, 3) }), '2026-12')
    renderCalendar({ view: 'schedule', data, date: '2025-01-01' })
    expect(screen.queryByText('Nenhuma transação neste período.')).not.toBeInTheDocument()
  })
})

describe('CalendarView · maturities', () => {
  const marks = [{ id: 'cdb', date: '2026-12-22', label: 'Vence: CDB Exemplo' }]
  const mark = () => screen.queryByRole('link', { name: 'Vence: CDB Exemplo' })

  it.each(['month', 'week', 'schedule'] as const)('shows them in the %s view', (view) => {
    renderCalendar({ view, date: '2026-12-22', marks })
    expect(mark()).toHaveAttribute('href', '/patrimonio')
  })

  it('keeps them in sight when the transactions do not fit', async () => {
    const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(150)
    renderCalendar({ marks: [{ id: 'cdb', date: '2026-12-15', label: 'Vence' }] })
    height.mockRestore()
    await userEvent.click(within(dayGroup(15)).getByRole('button', { name: /^Mais \d$/ }))
    const card = await screen.findByLabelText('Transações de 2026-12-15')
    expect(within(card).getByRole('link', { name: 'Vence' })).toBeInTheDocument()
  })

  it('leaves them out of a filtered calendar', () => {
    renderCalendar({ marks, query: { banks: [IDS.nu] } })
    expect(mark()).toBeNull()
  })
})
