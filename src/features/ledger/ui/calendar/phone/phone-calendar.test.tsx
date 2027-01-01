import { AppBarTitle, AppBarTitleProvider, AppBarTitleSlot } from '@/components/app-bar-title'
import type { AssetMark } from '@/features/assets/core/assets'
import {
  CALENDAR_PREFS_COOKIE,
  DEFAULT_CALENDAR_PREFS,
  type CalendarPrefs,
} from '@/features/ledger/core/calendar-prefs'
import { capitalize, monthName } from '@/features/ledger/core/calendar-views'
import { dayLongLabel } from '@/features/ledger/core/format'
import { monthRuler, WEEK_PX, type MonthLayout } from '@/features/ledger/core/phone-calendar'
import { CalendarView } from '@/features/ledger/ui/calendar-view'
import { LedgerShell } from '@/features/ledger/ui/ledger-shell'
import { blockOf, sampleData, sampleRefs, windowOf } from '@/features/ledger/ui/test-fixtures'
import { AppShell } from '@cbrl/design'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Activity } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhoneCalendarSkeleton } from './phone-skeleton'
import { MINI_ROW_PX, YEAR_NAME_PX } from './year-scroll'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(location.search),
}))
vi.mock('@/features/ledger/adapters/actions/categorize', () => ({
  findSimilarAction: vi.fn(),
  categorizeEntriesAction: vi.fn(),
  loadRulesAction: vi.fn(() => Promise.resolve({ ok: true, data: [] })),
  deleteRuleAction: vi.fn(),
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
vi.mock('@/features/ledger/adapters/actions/payments', () => ({
  markPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
  unmarkPaidAction: vi.fn(() => Promise.resolve({ ok: true })),
}))

const TODAY = '2026-12-15'
/** Width of the pagers: jsdom lays nothing out. */
const WIDTH = 350
const originalMatchMedia = globalThis.matchMedia
let reduced = false

beforeEach(() => {
  reduced = false
  globalThis.matchMedia = (query) => ({
    ...originalMatchMedia(query),
    matches: query.includes('width <') || (reduced && query.includes('reduced-motion')),
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH)
  // A smooth scroll that arrives at once, saying so as browsers do.
  HTMLElement.prototype.scrollTo = function scrollTo(
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    if (typeof options !== 'object') return
    if (options.top !== undefined) this.scrollTop = options.top
    if (options.left !== undefined) this.scrollLeft = options.left
    // An instant one is asked for while rendering: browsers tell of it only later.
    if (options.behavior !== 'instant') fireEvent.scroll(this)
  }
})
afterEach(() => {
  globalThis.matchMedia = originalMatchMedia
  vi.restoreAllMocks()
  document.cookie = `${CALENDAR_PREFS_COOKIE}=; Path=/; Max-Age=0`
})

const MATURITY = { id: 'cdb', date: '2026-12-22', label: 'Vence: CDB Exemplo' }

function renderPhone(
  search = '',
  prefs: Partial<CalendarPrefs> = {},
  data = sampleData(),
  marks: AssetMark[] = [],
) {
  history.replaceState(null, '', `/transacoes${search}`)
  return render(
    <LedgerShell refs={sampleRefs()}>
      <AppBarTitleProvider>
        <AppShell
          sections={[]}
          pathname="/transacoes"
          renderNavLink={(_, { children }) => <a href="/">{children}</a>}
          title={<AppBarTitleSlot fallback="Transações" />}
        >
          <CalendarView
            data={data}
            today={TODAY}
            prefs={{ ...DEFAULT_CALENDAR_PREFS, ...prefs }}
            marks={marks}
          />
        </AppShell>
      </AppBarTitleProvider>
    </LedgerShell>,
  )
}

const param = (name: string) => new URLSearchParams(location.search).get(name)
const title = () => screen.getByRole('heading', { level: 1 })
/** A day of the month grid. */
const day = (date: string) => {
  const month = `${capitalize(monthName(date.slice(0, 7)))} de ${date.slice(0, 4)}`
  return within(screen.getByRole('region', { name: month })).getByRole('button', {
    name: new RegExp(`^${dayLongLabel(date)}`),
  })
}
const monthScroller = () => screen.getByRole('group', { name: 'Meses' })
const weekStrip = () => screen.getByRole('group', { name: 'Semanas' })
const dayPages = () => screen.getByRole('group', { name: 'Dias' })
/** A finger drags `scroller` to `to` and lets go. */
function swipe(scroller: HTMLElement, to: { top?: number; left?: number }) {
  fireEvent.touchStart(scroller)
  if (to.top !== undefined) scroller.scrollTop = to.top
  if (to.left !== undefined) scroller.scrollLeft = to.left
  fireEvent.scroll(scroller)
  fireEvent.touchEnd(scroller)
}
const chooseView = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: /^Visualização/ }))
  await userEvent.click(await screen.findByRole('menuitemradio', { name }))
}

describe('phone calendar · month', () => {
  it('lists the chosen day under the month, without a history entry per day', async () => {
    renderPhone('?modo=mes')
    expect(title()).toHaveTextContent('Dezembro 2026')
    expect(day(TODAY)).toHaveAttribute('aria-pressed', 'true')
    expect(day(TODAY)).toHaveAttribute('aria-current', 'date')
    const before = history.length
    await userEvent.click(day('2026-12-05'))
    expect(param('data')).toBe('2026-12-05')
    expect(history.length).toBe(before)
    expect(screen.getByRole('region', { name: /5 de dezembro/ })).toBeInTheDocument()
  })

  it('follows the finger with the title, and the URL once it stops', async () => {
    renderPhone('?modo=mes&data=2026-12-05')
    const ruler = monthRuler(2021, 2031, WEEK_PX.list)
    swipe(monthScroller(), { top: ruler.topOf('2027-01') })
    expect(title()).toHaveTextContent('Janeiro 2027')
    expect(param('data')).toBe('2026-12-05')
    await waitFor(() => expect(param('data')).toBe('2027-01-01'))
    // Back on this month: today, not the 1st.
    swipe(monthScroller(), { top: ruler.topOf('2026-12') })
    await waitFor(() => expect(param('data')).toBe(TODAY))
  })

  it('waits for the finger to lift before it says where it stopped', async () => {
    renderPhone('?modo=mes&data=2026-12-05')
    const scroller = monthScroller()
    const ruler = monthRuler(2021, 2031, WEEK_PX.list)
    fireEvent.touchStart(scroller)
    scroller.scrollTop = ruler.topOf('2027-01')
    fireEvent.scroll(scroller)
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(param('data')).toBe('2026-12-05')
    fireEvent.touchCancel(scroller)
    await waitFor(() => expect(param('data')).toBe('2027-01-01'))
  })

  it.each<[string, MonthLayout]>([
    ['Compacto', 'compact'],
    ['Empilhado', 'stacked'],
    ['Detalhes', 'details'],
  ])('%s opens the tapped day, and the title goes back', async (name, layout) => {
    renderPhone('?modo=mes&data=2026-12-05')
    await chooseView(name)
    expect(document.cookie).toContain(layout)
    expect(day('2026-12-05')).not.toHaveAttribute('aria-pressed')
    await userEvent.click(day('2026-12-05'))
    expect(param('modo')).toBe('dia')
    expect(param('data')).toBe('2026-12-05')
    await userEvent.click(within(title()).getByRole('button', { name: /voltar para o mês/ }))
    expect(param('modo')).toBe('mes')
  })

  it.each<MonthLayout>(['compact', 'stacked', 'details'])(
    'marks full days and what does not fit (%s)',
    (monthLayout) => {
      const base = sampleData()
      const [entry] = base.entries.filter((e) => e.recurrence === 'none' || e.day !== null)
      if (entry === undefined) throw new Error('fixture without entries')
      const many = Array.from({ length: 6 }, (_, i) => ({
        ...entry,
        id: `many-${i}`,
        recurrence: 'none' as const,
        startMonth: '2026-12',
        endMonth: null,
        day: 20,
      }))
      renderPhone(
        '?modo=mes',
        { monthLayout },
        sampleData({
          entries: [...base.entries, ...many],
          overrides: [
            {
              entryId: 'many-1',
              month: '2026-12',
              amountCents: null,
              day: null,
              skipped: true,
              deleted: false,
            },
          ],
          payments: [{ entryId: 'many-0', month: '2026-12', paidOn: '2026-12-20' }],
        }),
      )
      expect(day('2026-12-20')).toHaveAccessibleName(/\d+ transações/)
      if (monthLayout === 'compact') expect(day('2026-12-20')).not.toHaveTextContent('+')
      else expect(day('2026-12-20')).toHaveTextContent(/\+\d/)
    },
  )

  it('"Hoje" brings today back, then goes into the day', async () => {
    renderPhone('?modo=mes&data=2026-11-03')
    const button = screen.getByRole('button', { name: 'Hoje' })
    await userEvent.click(button)
    expect(param('modo')).toBe('mes')
    expect(param('data')).toBeNull()
    await waitFor(() => expect(title()).toHaveTextContent('Dezembro 2026'))
    await userEvent.click(button)
    expect(param('modo')).toBe('dia')
    // The last level: it stays.
    await userEvent.click(button)
    expect(param('modo')).toBe('dia')
  })

  it.each([
    [false, '2027-02'],
    [true, '2027-02'],
    [false, '2029-05'],
  ])('"Hoje" answers mid-fling (reduced motion: %s, from %s)', async (still, away) => {
    reduced = still
    renderPhone('?modo=mes')
    const scroller = monthScroller()
    const home = scroller.scrollTop
    swipe(scroller, { top: monthRuler(2021, 2031, WEEK_PX.list).topOf(away) })
    // The URL still says today: the fling has not stopped.
    expect(param('data')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    // It lets go of the fling first.
    expect(scroller.style.overflow).toBe('hidden')
    await waitFor(() => expect(scroller.scrollTop).toBe(home))
    expect(scroller.style.overflow).toBe('')
    expect(title()).toHaveTextContent('Dezembro 2026')
    expect(param('modo')).toBe('mes')
  })

  it.each(['dia', '4dias'])('"Hoje" answers mid-swipe between days: %s', async (mode) => {
    renderPhone(`?modo=${mode}`)
    const pages = dayPages()
    const home = pages.scrollLeft
    // 30 days on, whatever a page is wide.
    swipe(pages, { left: home + (30 * WIDTH) / (mode === 'dia' ? 1 : 2) })
    expect(title()).toHaveTextContent('Janeiro 2027')
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await waitFor(() => expect(pages.scrollLeft).toBe(home))
    expect(title()).toHaveTextContent('Dezembro 2026')
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(param('data')).toBeNull()
    expect(pages.scrollLeft).toBe(home)
  })

  it('"Hoje" wins over a scroll that is just stopping', async () => {
    const frames: FrameRequestCallback[] = []
    renderPhone('?modo=dia')
    const pages = dayPages()
    const home = pages.scrollLeft
    swipe(pages, { left: home + 30 * WIDTH })
    // A slow phone: the frames come after the scroll counts as stopped.
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame')
    raf.mockImplementation((frame) => frames.push(frame))
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(param('data')).toBeNull()
    act(() => {
      while (frames.length > 0) frames.shift()?.(0)
    })
    raf.mockRestore()
    await waitFor(() => expect(pages.scrollLeft).toBe(home))
    expect(title()).toHaveTextContent('Dezembro 2026')
  })

  it('jumps instead of gliding with reduced motion', async () => {
    reduced = true
    renderPhone('?modo=mes&data=2026-11-03')
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    expect(title()).toHaveTextContent('Dezembro 2026')
  })

  it.each([false, true])(
    'picks today in the list under the month, back in its place, before going in (reduced motion: %s)',
    async (still) => {
      reduced = still
      renderPhone('?modo=mes&data=2026-12-05')
      const scroller = monthScroller()
      const home = scroller.scrollTop
      scroller.scrollTop = home + 20
      await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
      await waitFor(() => expect(scroller.scrollTop).toBe(home))
      expect(param('modo')).toBe('mes')
      expect(day(TODAY)).toHaveAttribute('aria-pressed', 'true')
    },
  )

  it.each([
    ['Vários dias', '4dias'],
    ['Lista', 'programacao'],
  ])('goes back into days as they were last seen: %s', async (name, mode) => {
    renderPhone('?modo=dia', { monthLayout: 'compact' })
    await chooseView(name)
    await userEvent.click(within(title()).getByRole('button', { name: /voltar para o mês/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    expect(param('modo')).toBe(mode)
    await userEvent.click(within(title()).getByRole('button', { name: /voltar para o mês/ }))
    await userEvent.click(day('2026-12-05'))
    expect(param('modo')).toBe(mode)
    expect(param('data')).toBe('2026-12-05')
  })

  it('leaves the paid to the filters, not to the menu', async () => {
    renderPhone('?modo=mes')
    await userEvent.click(screen.getByRole('button', { name: /^Visualização/ }))
    expect(await screen.findAllByRole('menuitemradio')).toHaveLength(4)
    expect(screen.queryByRole('menuitemcheckbox')).not.toBeInTheDocument()
  })

  it('narrows the days with the filters of the URL', () => {
    const marked = () =>
      within(screen.getByRole('region', { name: 'Dezembro de 2026' })).getAllByRole('button', {
        name: /transaç/,
      }).length
    const { unmount } = renderPhone('?modo=mes')
    const all = marked()
    unmount()
    renderPhone('?modo=mes&tipo=income')
    expect(marked()).toBeGreaterThan(0)
    expect(marked()).toBeLessThan(all)
  })

  it('shows the months read so far, and the balance from where it is known', () => {
    renderPhone('?modo=mes', { monthLayout: 'details' }, windowOf(sampleData(), '2026-12'))
    expect(screen.getByRole('region', { name: 'Novembro de 2026' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Dezembro de 2026' })).getAllByRole('button'),
    ).toHaveLength(31)
  })

  it('starts a new transaction today where no day is chosen', async () => {
    renderPhone('?modo=mes&data=2026-11-05', { monthLayout: 'compact' })
    await userEvent.click(screen.getByRole('button', { name: 'Nova transação' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByDisplayValue('15/12/2026')).toBeInTheDocument()
  })

  it('finds its place again after the screen was hidden', () => {
    const screenOf = (mode: 'visible' | 'hidden', view: string) => (
      <LedgerShell refs={sampleRefs()}>
        <Activity mode={mode}>
          <CalendarView
            key={view}
            data={sampleData()}
            today={TODAY}
            prefs={DEFAULT_CALENDAR_PREFS}
          />
        </Activity>
      </LedgerShell>
    )
    for (const [view, name] of [
      ['mes', 'Meses'],
      ['ano', 'Anos'],
      ['dia', 'Dias'],
    ] as const) {
      history.replaceState(null, '', `/transacoes?modo=${view}`)
      const { rerender, unmount } = render(screenOf('visible', view))
      const scroller = screen.getByRole('group', { name })
      const { scrollTop, scrollLeft } = scroller
      expect(scrollTop + scrollLeft).toBeGreaterThan(0)
      rerender(screenOf('hidden', view))
      scroller.scrollTop = 0
      scroller.scrollLeft = 0
      rerender(screenOf('visible', view))
      expect([scroller.scrollTop, scroller.scrollLeft]).toEqual([scrollTop, scrollLeft])
      unmount()
    }
  })

  it('starts a new transaction on the chosen day', async () => {
    renderPhone('?modo=mes&data=2026-12-05')
    await userEvent.click(screen.getByRole('button', { name: 'Nova transação' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByDisplayValue('05/12/2026')).toBeInTheDocument()
  })
})

describe('phone calendar · days', () => {
  it('swipes to the next day; the strip changes the week and picks a day', async () => {
    renderPhone('?modo=dia&data=2026-12-15')
    const pages = dayPages()
    swipe(pages, { left: pages.scrollLeft + WIDTH })
    // The strip follows before the finger lifts.
    expect(
      within(weekStrip()).getByRole('button', { name: /16 de dezembro/, pressed: true }),
    ).toBeInTheDocument()
    await waitFor(() => expect(param('data')).toBe('2026-12-16'))

    const strip = weekStrip()
    swipe(strip, { left: strip.scrollLeft + WIDTH })
    await waitFor(() => expect(param('data')).toBe('2026-12-23'))

    await userEvent.click(within(weekStrip()).getByRole('button', { name: /25 de dezembro/ }))
    expect(param('data')).toBe('2026-12-25')
    await waitFor(() => expect(pages.scrollLeft).toBe(Math.round(pages.scrollLeft / WIDTH) * WIDTH))
  })

  it('starts a new transaction on the day on screen', async () => {
    renderPhone('?modo=dia&data=2026-12-05')
    await userEvent.click(screen.getByRole('button', { name: 'Nova transação' }))
    const sheet = await screen.findByRole('dialog', { name: 'Nova transação' })
    expect(within(sheet).getByDisplayValue('05/12/2026')).toBeInTheDocument()
  })

  it('shows two days side by side, or every day in a list', async () => {
    renderPhone('?modo=dia&data=2026-12-15')
    await chooseView('Vários dias')
    expect(param('modo')).toBe('4dias')
    expect(within(weekStrip()).getAllByRole('button', { pressed: true })).toHaveLength(2)
    fireEvent.wheel(dayPages())

    await chooseView('Lista')
    expect(param('modo')).toBe('programacao')
    expect(screen.queryByRole('button', { name: /Ver / })).not.toBeInTheDocument()
  })

  it('scrolls the list of days without an end, one day after another', async () => {
    renderPhone('?modo=programacao&data=2026-12-15')
    const list = screen.getByRole('group', { name: 'Dias' })
    // It opens on the date, with the days before it above.
    const opened = list.scrollTop
    expect(opened).toBeGreaterThan(0)
    swipe(list, { top: opened + 4000 })
    expect(title()).not.toHaveTextContent('Dezembro 2026')
    await waitFor(() => expect(param('data')).not.toBe('2026-12-15'))
    // Far away it jumps back; near, it glides.
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await waitFor(() => expect(list.scrollTop).toBe(opened))
    swipe(list, { top: 0 })
    expect(within(list).getAllByRole('region').length).toBeGreaterThan(1)
  })

  it('keeps the day being read in place when older months arrive', async () => {
    const all = sampleData()
    let answer: (response: Response) => void = () => undefined
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (answer = resolve)))
    const opened = windowOf(all, '2026-12')
    renderPhone('?modo=programacao&data=2026-12-15', {}, opened)
    const list = screen.getByRole('group', { name: 'Dias' })
    expect(within(list).getByRole('status')).toHaveTextContent('Carregando as mais antigas')
    const before = list.scrollTop
    fireEvent.scroll(list)
    answer(Response.json(blockOf(all, '2000-01', '2026-12')))
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    vi.unstubAllGlobals()
    // More above it now: the list moved down by as much.
    expect(within(list).queryByRole('status')).not.toBeInTheDocument()
    expect(list.scrollTop).not.toBe(before)
    expect(title()).toHaveTextContent('Dezembro 2026')
  })

  it('stays put with small moves and without animations', async () => {
    reduced = true
    renderPhone('?modo=programacao&data=2026-12-15')
    const list = screen.getByRole('group', { name: 'Dias' })
    const opened = list.scrollTop
    swipe(list, { top: opened + 10 })
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(param('data')).toBe('2026-12-15')
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await waitFor(() => expect(list.scrollTop).toBe(opened))
  })

  it('joins several days across two weeks', () => {
    renderPhone('?modo=4dias&data=2026-12-26')
    expect(within(weekStrip()).getAllByRole('button', { pressed: true })).toHaveLength(2)
  })

  it('tells the days that end below zero', () => {
    const withBalance = (openingBalanceCents: number) => {
      const data = sampleData()
      return { ...data, accounts: data.accounts.map((a) => ({ ...a, openingBalanceCents })) }
    }
    const { unmount } = renderPhone('?modo=mes', {}, withBalance(-100_000_000))
    expect(day('2026-12-05')).toHaveAccessibleName(/saldo negativo/)
    // On the number, never on the whole cell.
    expect(within(day('2026-12-05')).getByText('5')).toHaveClass('text-destructive')
    unmount()
    renderPhone('?modo=mes', {}, withBalance(100_000_000))
    expect(day('2026-12-05')).not.toHaveAccessibleName(/saldo negativo/)
  })

  it('says when the list has nothing', () => {
    renderPhone('?modo=programacao', {}, sampleData({ entries: [] }))
    expect(screen.getByText('Nenhuma transação.')).toBeInTheDocument()
    fireEvent.scroll(screen.getByRole('group', { name: 'Dias' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    expect(title()).toHaveTextContent('Dezembro 2026')
  })

  it('starts over around a day far away', async () => {
    renderPhone('?modo=dia&data=2028-06-01')
    expect(title()).toHaveTextContent('Junho 2028')
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    expect(title()).toHaveTextContent('Dezembro 2026')
    expect(
      within(weekStrip()).getByRole('button', { name: /15 de dezembro/, pressed: true }),
    ).toBeInTheDocument()
  })

  it('fades what was paid, and only that', () => {
    const [base] = sampleData().entries
    const once = (id: string, description: string) => ({
      ...base!,
      id,
      description,
      kind: 'expense' as const,
      recurrence: 'none' as const,
      amountCents: -1000,
      startMonth: '2026-12',
      endMonth: null,
      day: 10,
    })
    renderPhone(
      '?modo=programacao&data=2026-12-10',
      {},
      sampleData({
        entries: [once('done', 'Quitada'), once('late', 'Em aberto')],
        overrides: [],
        payments: [{ entryId: 'done', month: '2026-12', paidOn: '2026-12-10' }],
      }),
    )
    expect(screen.getByRole('button', { name: /Quitada.*10,00/ })).toHaveClass('opacity-50')
    expect(screen.getByRole('button', { name: /Em aberto.*10,00/ })).not.toHaveClass('opacity-50')
  })

  it('opens the details of a transaction', async () => {
    renderPhone('?modo=programacao&data=2026-12-01')
    const [row] = screen.getAllByRole('listitem')
    if (row === undefined) throw new Error('empty list')
    const [open] = within(row).getAllByRole('button')
    if (open === undefined) throw new Error('row without a button')
    await userEvent.click(open)
    const sheet = await screen.findByRole('dialog', { name: 'Transação' })
    await userEvent.click(within(sheet).getAllByRole('button', { name: 'Fechar' })[0] ?? sheet)
    expect(screen.queryByRole('dialog', { name: 'Transação' })).not.toBeInTheDocument()
  })
})

describe('phone calendar · search', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('puts the field on top, alone, and gives the month back', async () => {
    renderPhone('?modo=mes&data=2026-12-10')
    const tools = screen.getByRole('group', { name: 'Busca e filtros' })
    await userEvent.click(within(tools).getByRole('button', { name: 'Buscar transações' }))
    expect(screen.queryByRole('group', { name: 'Busca e filtros' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Visualização/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hoje' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar transações' }), 'luz{Enter}')
    expect(within(dayPages()).getAllByRole('button', { name: /Luz/ }).length).toBeGreaterThan(1)
    // No balance: these are only some of the day's transactions.
    expect(dayPages()).not.toHaveTextContent('Saldo')
    await userEvent.click(screen.getByRole('button', { name: 'Fechar buscar transações' }))
    expect(location.search).toBe('?modo=mes&data=2026-12-10')
  })

  it('stays where it was scrolled to', () => {
    renderPhone('?q=luz')
    swipe(dayPages(), { top: 0 })
    swipe(dayPages(), { top: 60 })
    expect(dayPages().scrollTop).toBe(60)
    expect(param('data')).toBeNull()
  })
})

describe('phone calendar · years', () => {
  const yearScroller = () => screen.getByRole('group', { name: 'Anos' })

  it('opens on the quarter of its date, at once with reduced motion', async () => {
    reduced = true
    renderPhone('?modo=ano&data=2027-02-01')
    const january = yearScroller().scrollTop
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    expect(title()).toHaveTextContent('2026')
    expect(yearScroller().scrollTop).toBeLessThan(january)
    // Passing through the same year says nothing new.
    fireEvent.scroll(yearScroller())
    expect(title()).toHaveTextContent('2026')
  })

  it('tells the balance each year ends with, once it is known', () => {
    renderPhone('?modo=ano')
    const year = (name: string) => within(screen.getByRole('region', { name }))
    expect(year('2026').getByLabelText('Saldo no fim de 2026')).toHaveTextContent(/^-3\.560,00$/)
    expect(year('2025').queryByLabelText('Saldo no fim de 2025')).not.toBeInTheDocument()
  })

  it('keeps the date while it scrolls inside its year', async () => {
    renderPhone('?modo=ano&data=2026-03-10')
    swipe(yearScroller(), { top: yearScroller().scrollTop + 40 })
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(param('data')).toBe('2026-03-10')
  })

  it('goes out from a month and into another', async () => {
    renderPhone('?modo=mes')
    await userEvent.click(within(title()).getByRole('button', { name: /voltar para o ano/ }))
    expect(param('modo')).toBe('ano')
    expect(title()).toHaveTextContent('2026')
    expect(screen.queryByRole('button', { name: /^Visualização/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Março de 2026' }))
    expect(param('modo')).toBe('mes')
    expect(param('data')).toBe('2026-03-01')
  })

  it('scrolls through the years; "Hoje" comes back, then opens the month', async () => {
    renderPhone('?modo=ano')
    const scroller = yearScroller()
    swipe(scroller, { top: scroller.scrollTop + 900 })
    expect(title()).not.toHaveTextContent('2026')
    await waitFor(() => expect(param('data')).toMatch(/-01-01$/))
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await waitFor(() => expect(title()).toHaveTextContent('2026'))
    await userEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    expect(param('modo')).toBe('mes')
  })
})

describe('phone calendar · moves between levels', () => {
  /** What moved, by where it ends: jsdom animates nothing. */
  let moves: { ghost: boolean; frames: Keyframe[]; options: KeyframeAnimationOptions }[] = []
  let arrive: (() => void)[] = []

  beforeEach(() => {
    moves = []
    arrive = []
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value(this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
        moves.push({ ghost: this.hasAttribute('data-phone-ghost'), frames, options })
        const finished = new Promise<void>((resolve) => arrive.push(resolve))
        return { finished, cancel: vi.fn() }
      },
    })
    // Pieces with a size, so that one can be laid over the other.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function box(
      this: Element,
    ) {
      const mini = this.hasAttribute('data-phone-mini')
      return mini ? new DOMRect(250, 30, 100, 108) : new DOMRect(0, 60, 350, 360)
    })
  })
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'animate')
  })

  const ghosts = () => document.body.innerHTML.match(/data-phone-ghost/g)?.length ?? 0
  const landed = async () => {
    act(() => arrive.forEach((resolve) => resolve()))
    await waitFor(() => expect(ghosts()).toBe(0))
    moves = []
  }

  it('opens the month at the tapped week, and closes it again', async () => {
    renderPhone('?modo=mes', { monthLayout: 'compact' })
    await userEvent.click(day('2026-12-05'))
    // The two halves of the month, over the day that is already there.
    expect(param('modo')).toBe('dia')
    expect(moves.map((move) => move.ghost)).toEqual([true, true])
    expect(ghosts()).toBe(2)
    await landed()

    await userEvent.click(within(title()).getByRole('button', { name: /voltar para o mês/ }))
    expect(moves.map((move) => move.options.direction)).toEqual(['reverse', 'reverse'])
    // The day waits behind the halves.
    expect(ghosts()).toBe(3)
    await landed()
  })

  it('zooms out to the year and into a month', async () => {
    renderPhone('?modo=mes')
    await userEvent.click(within(title()).getByRole('button', { name: /voltar para o ano/ }))
    expect(moves.map((move) => move.ghost)).toEqual([true, false])
    expect(moves[0]?.frames.at(-1)?.transform).toContain('scale(')
    // A tap before it ends: the first move gives way.
    await userEvent.click(screen.getByRole('button', { name: 'Dezembro de 2026' }))
    expect(ghosts()).toBe(1)
    expect(param('modo')).toBe('mes')
    await landed()
  })

  it('slides the weeks to another layout, and fades what has no place in common', async () => {
    renderPhone('?modo=mes')
    await chooseView('Compacto')
    expect(moves.length).toBeGreaterThan(5)
    expect(ghosts()).toBe(0)
    await landed()

    await userEvent.click(day('2026-12-05'))
    await landed()
    await chooseView('Vários dias')
    expect(moves).toHaveLength(1)
    await landed()
    await chooseView('Lista')
    expect(moves).toHaveLength(1)
    await landed()
    await userEvent.click(within(title()).getByRole('button', { name: /voltar para o mês/ }))
    expect(moves.map((move) => move.options.duration)).toEqual([200])
  })
})

describe('phone calendar · hours', () => {
  it('puts what the bank timed on its hour, and the rest above', () => {
    const [entry] = sampleData().entries
    if (entry === undefined) throw new Error('fixture without entries')
    const at = (id: string, occurredAt: string | null) => ({
      ...entry,
      id,
      description: id,
      recurrence: 'none' as const,
      startMonth: '2026-12',
      endMonth: null,
      day: 10,
      occurredAt,
    })
    const data = sampleData({
      entries: [
        at('Café', '2026-12-10T12:15:00.000Z'),
        at('Jantar', '2026-12-10T14:40:00.000Z'),
        at('Aluguel', null),
      ],
    })
    const { unmount } = renderPhone('?modo=dia&data=2026-12-10', {}, data)
    const list = screen.getByRole('region', { name: /10 de dezembro/ })
    // From the first to the last, the empty hour between included.
    expect(within(list).getByText('09:00')).toBeInTheDocument()
    expect(within(list).getByText('10:00')).toBeInTheDocument()
    expect(within(list).getByText('11:00')).toBeInTheDocument()
    expect(within(list).queryByText('08:00')).not.toBeInTheDocument()
    unmount()
    renderPhone('?modo=4dias&data=2026-12-10', {}, data)
    expect(screen.getByText('9h')).toBeInTheDocument()
  })
})

describe('phone calendar · rows', () => {
  const [base] = sampleData().entries
  if (base === undefined) throw new Error('fixture without entries')
  const entry = {
    ...base,
    recurrence: 'none' as const,
    startMonth: '2026-12',
    endMonth: null,
    day: 10,
  }

  it.each(['?modo=dia&data=2026-12-10', '?modo=4dias&data=2026-12-10'])(
    'tells what is overdue (%s)',
    (search) => {
      renderPhone(
        search,
        {},
        sampleData({
          entries: [
            { ...entry, id: 'late', description: 'Vencida' },
            { ...entry, id: 'gone', description: 'Pulada' },
            { ...entry, id: 'bank', description: 'Do banco', fromBank: true },
            {
              ...entry,
              id: 'move',
              description: 'Reserva',
              kind: 'transfer',
              toAccountId: entry.accountId,
              budgetGroup: null,
            },
          ],
          overrides: [
            {
              entryId: 'gone',
              month: '2026-12',
              amountCents: null,
              day: null,
              skipped: true,
              deleted: false,
            },
          ],
        }),
      )
      const list = screen.getByRole('region', { name: /10 de dezembro/ })
      const late =
        within(list).queryAllByTitle(/^Atrasada/)[0] ??
        // Several days have no room for the toggle.
        within(list).getAllByLabelText('Atrasada')[0]
      expect(late).toBeDefined()
      expect(within(list).queryByText('Pulada')).not.toBeInTheDocument()
    },
  )
})

describe('phone calendar · pagers', () => {
  it('keep their page when the phone turns', () => {
    const resized: (() => void)[] = []
    const original = globalThis.ResizeObserver
    globalThis.ResizeObserver = class extends original {
      constructor(callback: ResizeObserverCallback) {
        super(callback)
        resized.push(() => callback([], this))
      }
    }
    try {
      renderPhone('?modo=dia&data=2026-12-15')
      const pages = dayPages()
      const page = pages.scrollLeft / WIDTH
      act(() => resized.forEach((resize) => resize()))
      expect(pages.scrollLeft).toBe(page * WIDTH)
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(2 * WIDTH)
      act(() => resized.forEach((resize) => resize()))
      expect(pages.scrollLeft).toBe(page * 2 * WIDTH)
    } finally {
      globalThis.ResizeObserver = original
    }
  })

  it('jump with reduced motion', async () => {
    reduced = true
    renderPhone('?modo=dia&data=2026-12-15')
    const pages = dayPages()
    const before = pages.scrollLeft
    await userEvent.click(within(weekStrip()).getByRole('button', { name: /16 de dezembro/ }))
    expect(pages.scrollLeft).toBe(before + WIDTH)
  })

  it('stay put while the page is hidden', async () => {
    renderPhone('?modo=dia&data=2026-12-15')
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(0)
    fireEvent.scroll(dayPages())
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(param('data')).toBe('2026-12-15')
  })
})

describe('on the server', () => {
  it('sends the skeleton and the desktop calendar: CSS shows one of them', () => {
    history.replaceState(null, '', '/transacoes?modo=mes')
    const view = renderToString(
      <LedgerShell refs={sampleRefs()}>
        <CalendarView data={sampleData()} today={TODAY} prefs={DEFAULT_CALENDAR_PREFS} />
      </LedgerShell>,
    )
    expect(view).toContain('md:hidden')
    expect(view).toContain('max-md:hidden')
  })

  it('has no app bar to write a title in', () => {
    render(
      <>
        <AppBarTitleSlot fallback="Transações" />
        <AppBarTitle>dezembro</AppBarTitle>
      </>,
    )
    expect(screen.getByText('Transações')).toBeInTheDocument()
    expect(screen.queryByText('dezembro')).not.toBeInTheDocument()
  })
})

describe('phone calendar · maturities', () => {
  it('marks the day an investment is due and lists it', async () => {
    renderPhone('?modo=mes', {}, sampleData(), [MATURITY])
    expect(day('2026-12-22')).toHaveAccessibleName(/Vence: CDB Exemplo$/)
    await userEvent.click(day('2026-12-22'))
    expect(screen.getByRole('link', { name: 'Vence: CDB Exemplo' })).toHaveAttribute(
      'href',
      '/patrimonio',
    )
  })

  it('lists its day even with no transactions', () => {
    renderPhone('?modo=programacao&data=2026-12-22', {}, sampleData({ entries: [] }), [MATURITY])
    expect(screen.getByRole('link', { name: 'Vence: CDB Exemplo' })).toBeInTheDocument()
  })
})

describe('PhoneCalendarSkeleton', () => {
  it('draws a blank month, hidden from assistive technology', () => {
    render(<PhoneCalendarSkeleton />)
    expect(screen.getAllByText('S', { selector: '[aria-hidden]' })).not.toHaveLength(0)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('opens the year on the row of its month, as the year does', () => {
    const { container } = render(<PhoneCalendarSkeleton />)
    const top = YEAR_NAME_PX + 3 * MINI_ROW_PX
    expect(container.innerHTML).toContain(
      `[html[data-cal-month=&quot;12&quot;]_&amp;]:-mt-[${top}px]`,
    )
  })
})
