import { NO_ASSETS, type Assets } from '@/features/assets/core/assets'
import { makeInvestment } from '@/features/assets/core/fixtures'
import { sampleData, sampleRefs } from '@/features/ledger/ui/test-fixtures'
import { render, screen } from '@testing-library/react'
import { Suspense, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PayablesPage from './(app)/(legacy)/a-pagar/page'
import AccountsPage from './(app)/(legacy)/contas/page'
import LegacyLayout from './(app)/(legacy)/layout'
import TimelinePage from './(app)/(legacy)/linha-do-tempo/page'
import SubscriptionsPage from './(app)/assinaturas/page'
import AppLayout, { SidebarShell } from './(app)/layout'
import GoalsPage from './(app)/objetivos/page'
import BudgetPage from './(app)/orcamento/page'
import AppLoading from './(app)/painel/loading'
import DashboardPage from './(app)/painel/page'
import AssetsPage from './(app)/patrimonio/page'
import CalendarPage from './(app)/transacoes/page'
import { ContentSkeleton, PainelSkeleton } from './_components/painel-skeleton'
import PainelLayout, { SignedInPainel } from './layout'

type Read<T> = { ok: true; data: T } | { ok: false }

const views = {
  loadRefs: vi.fn<() => Promise<Read<unknown>>>(),
  loadLedgerData:
    vi.fn<(scope: unknown, window: unknown, today: string) => Promise<Read<unknown>>>(),
  loadLedgerSince:
    vi.fn<(scope: unknown, since: string, today: string) => Promise<Read<unknown>>>(),
  loadBills: vi.fn<(scope: unknown, today: string) => Promise<Read<unknown>>>(),
  loadBudgetVersions: vi.fn<(scope: unknown) => Promise<Read<unknown>>>(),
  loadAccountBalances:
    vi.fn<
      (scope: unknown, first: string, later: string, today: string) => Promise<Read<unknown>>
    >(),
}
const bankHealth = vi.fn<() => Promise<{ ok: true; data: object } | { ok: false }>>(() =>
  Promise.resolve({ ok: true, data: {} }),
)
const connectedBanks = vi.fn<() => Promise<{ ok: true; data: string[] } | { ok: false }>>(() =>
  Promise.resolve({ ok: true, data: ['Nubank'] }),
)
vi.mock('@/features/ledger/adapters/actions/search', () => ({
  searchLedgerAction: vi.fn(() => Promise.resolve({ ok: false, error: 'n/a' })),
}))
vi.mock('@/features/ledger/adapters/views', () => ({
  loadRefs: () => views.loadRefs(),
  loadLedgerData: (u: unknown, w: unknown, t: string) => views.loadLedgerData(u, w, t),
  loadLedgerSince: (u: unknown, s: string, t: string) => views.loadLedgerSince(u, s, t),
  loadBills: (u: unknown, t: string) => views.loadBills(u, t),
  loadBudgetVersions: (u: unknown) => views.loadBudgetVersions(u),
  loadConnectedBanks: () => connectedBanks(),
  loadBankHealth: () => bankHealth(),
  loadAccountBalances: (u: unknown, f: string, l: string, t: string) =>
    views.loadAccountBalances(u, f, l, t),
}))
const PERSONAL = {
  id: 's1',
  name: 'Pessoal',
  kind: 'personal',
  icon: 'user',
  archived: false,
} as const
const SCOPE = { userId: 'u1', spaceId: 's1', space: PERSONAL, spaces: [PERSONAL] }
vi.mock('@/app/(signed-in)/_lib/session', () => ({
  requirePainelScope: () => Promise.resolve(SCOPE),
  todayIso: () => Promise.resolve('2026-12-15'),
}))
vi.mock('@/lib/viewer-day', () => ({
  viewerTimeZone: () => Promise.resolve('America/Sao_Paulo'),
}))
const getServerScope = vi.fn<() => Promise<typeof SCOPE | null>>()
vi.mock('@/features/spaces/adapters/scope', () => ({ getServerScope: () => getServerScope() }))
const listFeedItems = vi.fn<() => Promise<unknown[]>>()
vi.mock('@/features/spaces/adapters/space.repo', () => ({ listFeedItems: () => listFeedItems() }))
vi.mock('@/features/spaces/adapters/actions/connect-bank', () => ({
  startConnectionAction: vi.fn(),
  rememberConnectionAction: vi.fn(),
  findConnectionAction: vi.fn(),
}))
vi.mock('@/features/spaces/adapters/actions/spaces', () => ({
  switchSpaceAction: vi.fn(),
  createSpaceAction: vi.fn(),
  archiveSpaceAction: vi.fn(),
  assignFeedItemAction: vi.fn(),
}))
const getServerUser = vi.fn<() => Promise<{ id: string } | null>>()
const isNewAccount = vi.fn(() => Promise.resolve(false))
vi.mock('@/features/account/adapters/new-account', () => ({ isNewAccount: () => isNewAccount() }))
vi.mock('@/features/account/ui/signup-origin', () => ({
  SignupOrigin: () => <p>origem do cadastro</p>,
}))
vi.mock('@/lib/auth/server', () => ({ getServerUser: () => getServerUser() }))
type TestProfile = { id: string; displayName: string | null; avatarUrl: string | null }
const getProfile = vi.fn<() => Promise<TestProfile | null>>()
vi.mock('@/lib/db', () => ({ getProfile: () => getProfile() }))
const redirect = vi.fn<(url: string) => never>()
const notFound = vi.fn<() => never>()
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirect(url),
  notFound: () => notFound(),
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/painel',
  // `readBackend` (`@cbrl/next` 0.5.2) rethrows Next's control-flow errors; none here.
  unstable_rethrow: () => undefined,
}))
let prefsCookie: string | undefined
let sidebarCookie: string | undefined
let requestPath: string | null = '/contas'
// Outside a request in tests: the request-time marker is a no-op.
vi.mock('next/server', () => ({ connection: () => Promise.resolve() }))
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers(requestPath ? { 'x-pathname': requestPath } : {})),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const jar: Record<string, string | undefined> = {
          fluxi_calendar: prefsCookie,
          fluxi_sidebar: sidebarCookie,
        }
        const value = jar[name]
        return value === undefined ? undefined : { value }
      },
    }),
}))
vi.mock('@/features/ledger/ui/timeline-view', () => ({
  TimelineView: ({ window }: { window: { from: string; to: string } }) => (
    <p>timeline {`${window.from}..${window.to}`}</p>
  ),
}))
vi.mock('@/features/ledger/ui/subscriptions-view', () => ({
  SubscriptionsView: ({ today }: { today: string }) => <p>subscriptions {`@${today}`}</p>,
}))
vi.mock('@/features/ledger/ui/payables-view', () => ({
  PayablesView: ({ window, today }: { window: { from: string; to: string }; today: string }) => (
    <p>payables {`${window.from}..${window.to}@${today}`}</p>
  ),
}))
vi.mock('@/features/ledger/ui/accounts-view', () => ({
  AccountsView: ({ firstMonth }: { firstMonth: string }) => <p>accounts {firstMonth}</p>,
}))
const loadAssets = vi.fn<(scope: unknown) => Promise<Read<Assets>>>()
vi.mock('@/features/assets/adapters/assets.repo', () => ({
  loadAssets: (scope: unknown) => loadAssets(scope),
}))
vi.mock('@/features/assets/ui/assets-view', () => ({
  AssetsView: ({ assets, today }: { assets: Assets; today: string }) => (
    <p>assets {`${assets.investments.length}@${today}`}</p>
  ),
}))
const loadGoals = vi.fn<(scope: unknown) => Promise<Read<unknown>>>()
vi.mock('@/features/goals/adapters/goals.repo', () => ({ loadGoals: (u: unknown) => loadGoals(u) }))
vi.mock('@/features/goals/ui/goals-view', () => ({
  GoalsView: ({ goals, today }: { goals: unknown[]; today: string }) => (
    <p>goals {`${goals.length}@${today}`}</p>
  ),
}))
vi.mock('@/features/ledger/ui/budget-view', () => ({
  BudgetView: ({ versions, today }: { versions: unknown[]; today: string }) => (
    <p>budget {`${versions.length}@${today}`}</p>
  ),
}))
vi.mock('@/features/ledger/ui/dashboard/dashboard-view', () => ({
  DashboardView: ({
    versions,
    today,
    connectedBanks: banks,
    bills,
  }: {
    versions: unknown[]
    today: string
    connectedBanks: string[]
    bills: unknown
  }) => (
    <p>
      dashboard{' '}
      {`${versions.length}@${today} [${banks.join(',')}] ${bills === null ? 'sem contas' : 'contas ok'}`}
    </p>
  ),
}))
vi.mock('@/features/ledger/ui/calendar-view', () => ({
  CalendarView: (props: { today: string; prefs: { view: string; weekends: boolean } }) => (
    <p>
      calendar {`${props.prefs.view}@${props.today}`}
      {props.prefs.weekends ? '' : ' sem fins de semana'}
    </p>
  ),
}))
vi.mock('@/features/ledger/ui/ledger-shell', () => ({
  // Before the shell has the refs (the static shell): the skeletons draw the hinted rows.
  useLedgerRefs: () => null,
  LedgerShell: ({ children, refs }: { children: React.ReactNode; refs: { banks: unknown[] } }) => (
    <section aria-label={`shell com ${refs.banks.length} bancos`}>{children}</section>
  ),
}))
vi.mock('./_components/app-sidebar', () => ({
  AppSidebar: ({
    children,
    defaultOpen,
    account,
  }: {
    children: React.ReactNode
    defaultOpen: boolean
    account: { name: string | null; email: string | null; avatarUrl: string | null }
  }) => (
    <div
      aria-label="menu lateral"
      role="region"
      data-open={String(defaultOpen)}
      data-account={JSON.stringify(account)}
    >
      {children}
    </div>
  ),
}))

const openCalendar = (query: Record<string, string> = {}) =>
  CalendarPage({ searchParams: Promise.resolve(query) })

const ok = <T,>(data: T): Read<T> => ({ ok: true, data })

beforeEach(() => {
  views.loadRefs.mockResolvedValue(ok(sampleRefs()))
  views.loadLedgerData.mockResolvedValue(ok(sampleData()))
  views.loadLedgerSince.mockResolvedValue(ok(sampleData()))
  views.loadBills.mockResolvedValue(ok({ entries: [], overrides: [], payments: [] }))
  views.loadBudgetVersions.mockResolvedValue(ok([{}, {}]))
  loadGoals.mockResolvedValue(ok([{}]))
  loadAssets.mockResolvedValue(ok({ ...NO_ASSETS, investments: [makeInvestment()] }))
  views.loadAccountBalances.mockResolvedValue(ok({ firstMonth: '2026-11' }))
  getServerUser.mockResolvedValue({ id: 'u1' })
  getProfile.mockResolvedValue({ id: 'u1', displayName: 'Ana', avatarUrl: null })
  getServerScope.mockResolvedValue(SCOPE)
  listFeedItems.mockResolvedValue([])
})
afterEach(() => vi.clearAllMocks())

describe('painel pages', () => {
  it('timeline loads the window around the count start', async () => {
    render(await TimelinePage())
    expect(screen.getByRole('heading', { level: 1, name: 'Linha do tempo' })).toBeInTheDocument()
    expect(screen.getByText('timeline 2026-09..2028-12')).toBeInTheDocument()
  })

  it('a pagar loads 12 months back to next month with today', async () => {
    render(await PayablesPage())
    expect(screen.getByRole('heading', { level: 1, name: 'A pagar' })).toBeInTheDocument()
    expect(screen.getByText('payables 2025-12..2027-01@2026-12-15')).toBeInTheDocument()
  })

  it('a search opens with today, or with the calendar behind it when that is older', async () => {
    await openCalendar({ q: 'luz', data: '2027-06-10' })
    expect(views.loadLedgerSince).toHaveBeenLastCalledWith(SCOPE, '2026-12', '2026-12-15')
    await openCalendar({ q: '', data: '2026-02-10' })
    expect(views.loadLedgerSince).toHaveBeenLastCalledWith(SCOPE, '2026-01', '2026-12-15')
  })

  it('accounts load balances from this month to a year later', async () => {
    render(await AccountsPage())
    expect(screen.getByText('accounts 2026-11')).toBeInTheDocument()
    expect(views.loadAccountBalances).toHaveBeenCalledWith(
      SCOPE,
      '2026-12',
      '2027-12',
      '2026-12-15',
    )
  })

  it('budget opens on this month with the budget versions', async () => {
    render(await BudgetPage())
    expect(screen.getByText('budget 2@2026-12')).toBeInTheDocument()
    expect(views.loadLedgerSince).toHaveBeenCalledWith(SCOPE, '2026-12', '2026-12-15')
  })

  it('goals load the ledger up to this month, the budget versions and the goals', async () => {
    render(await GoalsPage())
    expect(screen.getByText('goals 1@2026-12')).toBeInTheDocument()
    expect(views.loadLedgerData).toHaveBeenCalledWith(
      SCOPE,
      { from: '2026-12', to: '2026-12' },
      '2026-12-15',
    )
    expect(loadGoals).toHaveBeenCalledWith(SCOPE)
  })

  it('subscriptions load the ledger from this month on', async () => {
    render(await SubscriptionsPage())
    expect(screen.getByText('subscriptions @2026-12-15')).toBeInTheDocument()
    expect(views.loadLedgerSince).toHaveBeenCalledWith(SCOPE, '2026-12', '2026-12-15')
  })

  it('assets load the ledger from this month on and the goals to link', async () => {
    render(await AssetsPage())
    expect(screen.getByText('assets 1@2026-12-15')).toBeInTheDocument()
    expect(views.loadLedgerSince).toHaveBeenCalledWith(SCOPE, '2026-12', '2026-12-15')
    expect(loadGoals).toHaveBeenCalledWith(SCOPE)
  })

  it('dashboard and calendar still open without the assets', async () => {
    bankHealth.mockResolvedValueOnce({ ok: false })
    loadAssets.mockResolvedValue({ ok: false })
    render(await DashboardPage())
    expect(screen.getByText(/^dashboard 2@2026-12-15/)).toBeInTheDocument()
    render(await openCalendar())
    expect(screen.getByText(/^calendar month@/)).toBeInTheDocument()
  })

  it('dashboard opens on this month and reads the bills on their own', async () => {
    render(await DashboardPage())
    expect(screen.getByText('dashboard 2@2026-12-15 [Nubank] contas ok')).toBeInTheDocument()
    expect(views.loadLedgerSince).toHaveBeenCalledWith(SCOPE, '2026-12', '2026-12-15')
    expect(views.loadBills).toHaveBeenCalledWith(SCOPE, '2026-12-15')
    expect(views.loadBudgetVersions).toHaveBeenCalledWith(SCOPE)
  })

  it('dashboard still renders when the connected banks or the bills cannot be read', async () => {
    connectedBanks.mockResolvedValueOnce({ ok: false })
    views.loadBills.mockResolvedValueOnce({ ok: false })
    render(await DashboardPage())
    expect(screen.getByText('dashboard 2@2026-12-15 [] sem contas')).toBeInTheDocument()
  })

  it('calendar opens on the months of its view, with the saved preferences', async () => {
    prefsCookie = JSON.stringify({ view: 'year', weekends: false })
    const { unmount } = render(await openCalendar())
    expect(screen.getByText('calendar year@2026-12-15 sem fins de semana')).toBeInTheDocument()
    expect(views.loadLedgerSince).toHaveBeenLastCalledWith(SCOPE, '2026-01', '2026-12-15')
    unmount()
    prefsCookie = '{nada'
    render(await openCalendar())
    expect(screen.getByText('calendar month@2026-12-15')).toBeInTheDocument()
    // The grid shows the last days of the month before.
    expect(views.loadLedgerSince).toHaveBeenLastCalledWith(SCOPE, '2026-11', '2026-12-15')
    await openCalendar({ modo: 'dia', data: '2024-03-10' })
    expect(views.loadLedgerSince).toHaveBeenLastCalledWith(SCOPE, '2024-03', '2026-12-15')
    prefsCookie = undefined
  })

  it('degrades every page when the backend is unavailable', async () => {
    views.loadRefs.mockResolvedValue({ ok: false })
    views.loadLedgerData.mockResolvedValue({ ok: false })
    views.loadLedgerSince.mockResolvedValue({ ok: false })
    for (const page of [
      await TimelinePage(),
      await PayablesPage(),
      await AccountsPage(),
      await BudgetPage(),
      await GoalsPage(),
      await SubscriptionsPage(),
      await AssetsPage(),
      await DashboardPage(),
      await openCalendar(),
    ]) {
      const { unmount } = render(page)
      expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
      unmount()
    }
  })
})

describe('painel static shell', () => {
  it('streams the session and the sidebar behind the painel skeleton', () => {
    // The layouts render only the boundary: their request reads stay out of the shell.
    const painel: ReactElement<{ fallback: ReactElement }> = PainelLayout({ children: null })
    const app: ReactElement<{ fallback: ReactElement }> = AppLayout({ children: null })
    for (const layout of [painel, app]) {
      expect(layout.type).toBe(Suspense)
      expect(layout.props.fallback.type).toBe(PainelSkeleton)
    }
  })

  it('shows the skeletons while the data loads', () => {
    // Screen readers hear one status; the drawn skeleton is inert, hidden from
    // them, and carries no real text (its labels are CSS-only), so nothing
    // duplicates the page that replaces it.
    for (const ui of [
      <PainelSkeleton key="p" />,
      <AppLoading key="a" />,
      <ContentSkeleton key="c" />,
    ]) {
      const { unmount } = render(ui)
      expect(screen.getByRole('status')).toHaveTextContent('Carregando…')
      expect(screen.queryAllByRole('button')).toHaveLength(0)
      expect(screen.queryByRole('heading')).toBeNull()
      unmount()
    }
  })
})

describe('painel layouts', () => {
  it('wraps the pages in the ledger shell with the user refs', async () => {
    render(await SignedInPainel({ children: <p>conteúdo</p> }))
    expect(screen.getByRole('region', { name: 'shell com 2 bancos' })).toBeInTheDocument()
    expect(screen.getByText('conteúdo')).toBeInTheDocument()
  })

  it('the legacy screens do not exist in production', () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    notFound.mockImplementation(() => {
      throw new Error('not found')
    })
    expect(() => LegacyLayout({ children: null })).toThrow('not found')
    vi.unstubAllEnvs()
  })

  it('asks where the person came from only when the account is new', async () => {
    const { unmount } = render(await SidebarShell({ children: null }))
    expect(screen.queryByText('origem do cadastro')).toBeNull()
    unmount()
    isNewAccount.mockResolvedValueOnce(true)
    render(await SidebarShell({ children: null }))
    expect(screen.getByText('origem do cadastro')).toBeInTheDocument()
  })

  it('the new layout puts the pages in the sidebar shell, as this browser left it', async () => {
    const { unmount } = render(await SidebarShell({ children: <p>calendário</p> }))
    const shell = screen.getByRole('region', { name: 'menu lateral' })
    expect(shell).toHaveTextContent('calendário')
    expect(shell).toHaveAttribute('data-open', 'true')
    unmount()
    sidebarCookie = 'collapsed'
    render(await SidebarShell({ children: <p>calendário</p> }))
    expect(screen.getByRole('region', { name: 'menu lateral' })).toHaveAttribute(
      'data-open',
      'false',
    )
    sidebarCookie = undefined
  })

  it('the menu shows the profile, falling back to the session claims', async () => {
    const session = { id: 'u1', email: 'ana@x.test', name: 'Ana G', avatarUrl: 'https://a/p.png' }
    getServerUser.mockResolvedValue(session)
    const { unmount } = render(await SidebarShell({ children: null }))
    expect(
      JSON.parse(
        screen.getByRole('region', { name: 'menu lateral' }).getAttribute('data-account') ?? '',
      ),
    ).toEqual({ name: 'Ana', email: 'ana@x.test', avatarUrl: 'https://a/p.png' })
    unmount()
    getProfile.mockRejectedValue(new Error('db down'))
    render(await SidebarShell({ children: null }))
    expect(
      JSON.parse(
        screen.getByRole('region', { name: 'menu lateral' }).getAttribute('data-account') ?? '',
      ),
    ).toEqual({ name: 'Ana G', email: 'ana@x.test', avatarUrl: 'https://a/p.png' })
  })

  it('the menu is empty without a session', async () => {
    getServerUser.mockResolvedValue(null)
    render(await SidebarShell({ children: null }))
    expect(screen.getByRole('region', { name: 'menu lateral' })).toHaveAttribute(
      'data-account',
      JSON.stringify({ name: null, email: null, avatarUrl: null }),
    )
  })

  it('the legacy screens render inside the app shell, with no chrome of their own', () => {
    render(LegacyLayout({ children: <p>antigo</p> }))
    expect(screen.getByText('antigo')).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
  })

  it('degrades the painel when the spaces cannot be resolved', async () => {
    getServerScope.mockRejectedValueOnce(new Error('db down'))
    render(await SignedInPainel({ children: <p>conteúdo</p> }))
    expect(screen.queryByText('conteúdo')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'shell com 0 bancos' })).toBeInTheDocument()
  })

  it('degrades the painel when the session vanishes while resolving the space', async () => {
    getServerScope.mockResolvedValueOnce(null)
    render(await SignedInPainel({ children: <p>conteúdo</p> }))
    expect(screen.queryByText('conteúdo')).not.toBeInTheDocument()
  })

  it('keeps the sidebar without the switcher when the spaces cannot be read', async () => {
    getServerScope.mockRejectedValueOnce(new Error('db down'))
    render(await SidebarShell({ children: <p>calendário</p> }))
    expect(screen.getByRole('region', { name: 'menu lateral' })).toHaveTextContent('calendário')
  })

  it('falls back to empty refs when the backend is down', async () => {
    views.loadRefs.mockResolvedValue({ ok: false })
    render(await SignedInPainel({ children: null }))
    expect(screen.getByRole('region', { name: 'shell com 0 bancos' })).toBeInTheDocument()
  })

  it('redirects a signed-out visitor to the login', async () => {
    getServerUser.mockResolvedValue(null)
    redirect.mockImplementation(() => {
      throw new Error('redirected')
    })
    await expect(SignedInPainel({ children: null })).rejects.toThrow('redirected')
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fcontas')
  })

  it('sends the visitor back to the painel when the page is unknown', async () => {
    getServerUser.mockResolvedValue(null)
    requestPath = null
    redirect.mockImplementation(() => {
      throw new Error('redirected')
    })
    await expect(SignedInPainel({ children: null })).rejects.toThrow('redirected')
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fpainel')
    requestPath = '/contas'
  })
})
