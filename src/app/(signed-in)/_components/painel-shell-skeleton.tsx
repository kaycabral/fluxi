'use client'

import { NAV_LABEL, NAV_SECTIONS } from '@/app/(signed-in)/_components/nav'
import { BudgetSkeleton } from '@/app/(signed-in)/_components/skeletons/budget-skeleton'
import { CalendarSkeleton } from '@/app/(signed-in)/_components/skeletons/calendar-skeleton'
import { DashboardSkeleton } from '@/app/(signed-in)/_components/skeletons/dashboard-skeleton'
import { GoalsSkeleton } from '@/app/(signed-in)/_components/skeletons/goals-skeleton'
import { LoadingStatus, SKELETON_ROOT } from '@/app/(signed-in)/_components/skeletons/parts'
import { TransactionsSkeleton } from '@/app/(signed-in)/_components/skeletons/transactions-skeleton'
import {
  AppShell,
  type AppShellNavLink,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Skeleton,
} from '@cbrl/design'
import { ChevronsUpDown } from 'lucide-react'
import { usePathname } from 'next/navigation'

/** The skeleton of the screen at `pathname` (the legacy screens get the generic one). */
export function RouteSkeleton({ pathname }: { pathname: string }) {
  if (pathname === '/painel') return <DashboardSkeleton />
  if (pathname.startsWith('/calendario')) return <CalendarSkeleton />
  if (pathname.startsWith('/transacoes')) return <TransactionsSkeleton />
  if (pathname.startsWith('/orcamento')) return <BudgetSkeleton />
  if (pathname.startsWith('/objetivos')) return <GoalsSkeleton />
  return <GenericContentSkeleton />
}

/** A page's content for screens with no skeleton of their own (the legacy ones). */
export function GenericContentSkeleton() {
  return (
    <>
      <LoadingStatus />
      <div {...SKELETON_ROOT} className="grid gap-4 p-4 md:p-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    </>
  )
}

/** The pages drawn but inert (the real shell brings the links). */
const inertNavLink: AppShellNavLink = (_item, { children }) => <span aria-hidden>{children}</span>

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
          <ChevronsUpDown className="text-muted-foreground ml-auto size-4" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function ShellSkeleton({ open, pathname }: { open: boolean; pathname: string }) {
  return (
    // Fixed state (no onOpenChange): the skeleton only mirrors the real shell.
    <AppShell
      sections={NAV_SECTIONS}
      navLabel={NAV_LABEL}
      pathname={pathname}
      renderNavLink={inertNavLink}
      open={open}
      footer={<FooterSkeleton />}
    >
      <RouteSkeleton pathname={pathname} />
    </AppShell>
  )
}

/**
 * The painel's chrome and the screen's skeleton while the session, the space
 * and the sidebar load: the very same design-system `AppShell` as the real
 * chrome. The static shell cannot read the sidebar cookie, so it draws the
 * shell both ways and CSS keeps the one `<html data-sidebar>` names (set before
 * the first paint by `SidebarStateScript`): the real shell then takes the very
 * same place.
 */
export function PainelShellSkeleton() {
  const pathname = usePathname()
  return (
    <>
      {/* The one status screen readers hear; the drawing below is inert. */}
      <LoadingStatus />
      <div {...SKELETON_ROOT} className="h-app w-full overflow-hidden">
        <div className="contents [html[data-sidebar=collapsed]_&]:hidden">
          <ShellSkeleton open pathname={pathname} />
        </div>
        <div className="hidden [html[data-sidebar=collapsed]_&]:contents">
          <ShellSkeleton open={false} pathname={pathname} />
        </div>
      </div>
    </>
  )
}
