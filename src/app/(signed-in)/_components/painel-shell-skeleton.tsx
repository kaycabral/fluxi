'use client'

import { NAV_LABEL, NAV_SECTIONS } from '@/app/(signed-in)/_components/nav'
import { AssetsSkeleton } from '@/app/(signed-in)/_components/skeletons/assets-skeleton'
import { BudgetSkeleton } from '@/app/(signed-in)/_components/skeletons/budget-skeleton'
import { CalendarSkeleton } from '@/app/(signed-in)/_components/skeletons/calendar-skeleton'
import { DashboardSkeleton } from '@/app/(signed-in)/_components/skeletons/dashboard-skeleton'
import { GoalsSkeleton } from '@/app/(signed-in)/_components/skeletons/goals-skeleton'
import { LoadingStatus, SKELETON_ROOT } from '@/app/(signed-in)/_components/skeletons/parts'
import { SubscriptionsSkeleton } from '@/app/(signed-in)/_components/skeletons/subscriptions-skeleton'
import {
  AppShell,
  type AppShellNavLink,
  Main,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Skeleton,
  cn,
} from '@cbrl/design'
import { usePathname } from 'next/navigation'

/** The skeleton of the screen at `pathname` (the legacy screens get the generic one). */
export function RouteSkeleton({ pathname }: { pathname: string }) {
  if (pathname === '/painel') return <DashboardSkeleton />
  if (pathname.startsWith('/transacoes')) return <CalendarSkeleton />
  if (pathname.startsWith('/assinaturas')) return <SubscriptionsSkeleton />
  if (pathname.startsWith('/orcamento')) return <BudgetSkeleton />
  if (pathname.startsWith('/objetivos')) return <GoalsSkeleton />
  if (pathname.startsWith('/patrimonio')) return <AssetsSkeleton />
  return <GenericContentSkeleton />
}

/** A page's content for screens with no skeleton of their own (the legacy ones). */
export function GenericContentSkeleton() {
  return (
    <>
      <LoadingStatus />
      <Main {...SKELETON_ROOT}>
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </Main>
    </>
  )
}

/** The pages drawn but inert (the real shell brings the links). */
const inertNavLink: AppShellNavLink = (_item, { children }) => <span aria-hidden>{children}</span>

/** The "Procurar" row over the pages: without it they would move down a line when the shell arrives. */
const INERT_SEARCH = { label: 'Procurar', shortcut: 'Ctrl+K', onSelect: () => undefined }

/** The space + account menu, blank until the session loads. */
function FooterSkeleton() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" disabled tabIndex={-1}>
          <Skeleton className="size-8 shrink-0 rounded-md" />
          <span className="flex min-w-0 flex-1 flex-col gap-1 text-left">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3 w-24" />
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function ShellSkeleton({ pathname }: { pathname: string }) {
  return (
    // Fixed state (no onOpenChange): the skeleton only mirrors the real shell.
    <AppShell
      sections={NAV_SECTIONS}
      navLabel={NAV_LABEL}
      pathname={pathname}
      renderNavLink={inertNavLink}
      open
      search={INERT_SEARCH}
      footer={<FooterSkeleton />}
    >
      <RouteSkeleton pathname={pathname} />
    </AppShell>
  )
}

/** Where the DS puts a collapsed sidebar, for a shell drawn open. */
const COLLAPSED =
  '[html[data-sidebar=collapsed]_&_[data-slot=sidebar-gap]]:w-0 [html[data-sidebar=collapsed]_&_[data-slot=sidebar-container]]:left-[calc(var(--sidebar-width)*-1)] **:data-[slot=sidebar-container]:transition-none **:data-[slot=sidebar-gap]:transition-none'

/**
 * The painel's chrome and the screen's skeleton while the session, the space
 * and the sidebar load: the very same design-system `AppShell` as the real
 * chrome. The static shell cannot read the sidebar cookie, so it draws the
 * sidebar open and CSS tucks it away when `<html data-sidebar>` says collapsed
 * (set before the first paint by `SIDEBAR_STATE_SCRIPT`), where the DS puts a
 * collapsed one. Drawn once: of two drawings the second arrives later, and a
 * reload would show an empty page until it did.
 */
export function PainelShellSkeleton() {
  const pathname = usePathname()
  return (
    <>
      {/* The one status screen readers hear; the drawing below is inert. */}
      <LoadingStatus />
      <div {...SKELETON_ROOT} className={cn('h-app w-full overflow-hidden', COLLAPSED)}>
        <ShellSkeleton pathname={pathname} />
      </div>
    </>
  )
}
