'use client'

import { requestNewGoal } from '@/features/goals/ui/new-goal-request'
import { useLedgerUi } from '@/features/ledger/ui/ledger-shell'
import type { Space } from '@/features/spaces/core/space'
import { type MenuAccount, SpaceAccountMenu } from '@/features/spaces/ui/space-account-menu'
import { useSignOut } from '@/hooks/use-sign-out'
import { writeBrowserCookie } from '@/lib/browser-cookie'
import {
  AppShell,
  type AppShellAction,
  type AppShellNavLink,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  SidebarMenu,
  SidebarMenuItem,
  useIsMobile,
} from '@cbrl/design'
import { History, LogOut, Plus, Settings } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { NAV_LABEL, NAV_SECTIONS } from './nav'
import { settingsHash, SettingsModal } from './settings-modal'
import { SIDEBAR_ATTRIBUTE, SIDEBAR_COOKIE } from './sidebar-state'

const renderNavLink: AppShellNavLink = (item, { onNavigate, children }) => (
  <Link href={{ pathname: item.href }} onClick={onNavigate}>
    {children}
  </Link>
)

/**
 * The painel's chrome: the design system's `AppShell` (the Claude-app shell —
 * toolbar, peek, spacing — owned by the DS; nothing here restyles it). The
 * app only supplies its data: the pages, the space + account menu at the
 * bottom ("Configurações" opens the settings modal, the MVP screens outside
 * production, "Sair") and the expanded state remembered in a cookie.
 */
export function AppSidebar({
  legacyScreens,
  defaultOpen,
  spaces,
  account,
  children,
}: {
  /** The current space and the user's spaces (null when they could not be read). */
  spaces: { current: Space; all: readonly Space[] } | null
  /** Who is signed in (profile, falling back to the session). */
  account: MenuAccount
  /** Show the way back to the MVP screens (never in production). */
  legacyScreens: boolean
  /** Expanded or collapsed, as this browser left it (cookie read by the server). */
  defaultOpen: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const changeOpen = (next: boolean) => {
    setOpen(next)
    writeBrowserCookie(SIDEBAR_COOKIE, next ? 'open' : 'collapsed', { path: '/painel' })
    // The loading shell reads the state from here (see `SidebarStateScript`).
    document.documentElement.dataset[SIDEBAR_ATTRIBUTE] = next ? 'open' : 'collapsed'
  }
  const pathname = usePathname()
  const signOut = useSignOut()
  const isMobile = useIsMobile()
  const { openNew } = useLedgerUi()
  useSettingsShortcut()
  // Phones only: the page's create button moves to the drawer (desktop keeps it in the page).
  const primaryAction = isMobile ? createActionFor(pathname, openNew) : undefined

  return (
    <AppShell
      sections={NAV_SECTIONS}
      navLabel={NAV_LABEL}
      pathname={pathname}
      renderNavLink={renderNavLink}
      open={open}
      onOpenChange={changeOpen}
      primaryAction={primaryAction}
      // Phones: the round initials open the settings straight away (Claude app).
      mobileAccount={{
        name: account.name,
        secondary: account.email,
        avatarUrl: account.avatarUrl,
        label: 'Configurações',
        onOpen: () => {
          window.location.hash = settingsHash('conta')
        },
      }}
      footer={
        <SidebarMenu>
          <SidebarMenuItem>
            <SpaceAccountMenu account={account} spaces={spaces}>
              <DropdownMenuItem asChild>
                <a href={settingsHash('conta')} aria-keyshortcuts="Control+Comma">
                  <Settings aria-hidden />
                  Configurações
                  <DropdownMenuShortcut aria-hidden>Ctrl+,</DropdownMenuShortcut>
                </a>
              </DropdownMenuItem>
              {legacyScreens && (
                <DropdownMenuItem asChild>
                  <Link href="/painel/linha-do-tempo">
                    <History aria-hidden />
                    Telas antigas
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut aria-hidden />
                Sair
              </DropdownMenuItem>
            </SpaceAccountMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      }
    >
      {children}
      <SettingsModal
        account={account}
        space={spaces?.current ?? null}
        spaces={spaces}
        onSignOut={() => void signOut()}
      />
    </AppShell>
  )
}

const within = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`)

/**
 * The current page's create action, as the phone drawer shows it: the same
 * label and the same flow as the page's own button (hidden below `md`).
 */
export function createActionFor(pathname: string, openNew: () => void): AppShellAction | undefined {
  if (within(pathname, '/painel/transacoes') || within(pathname, '/painel/calendario')) {
    return { label: 'Nova transação', icon: Plus, onSelect: () => openNew() }
  }
  if (within(pathname, '/painel/objetivos')) {
    return { label: 'Novo objetivo', icon: Plus, onSelect: requestNewGoal }
  }
  return undefined
}

/** Ctrl/⌘+, opens the settings (as in the Claude app). */
function useSettingsShortcut() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === ',' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        window.location.hash = settingsHash('conta')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
