'use client'

import { AppBarTitleProvider, AppBarTitleSlot } from '@/components/app-bar-title'
import { useLedgerUi } from '@/features/ledger/ui/ledger-shell'
import type { Space } from '@/features/spaces/core/space'
import { type MenuAccount, SpaceAccountMenu } from '@/features/spaces/ui/space-account-menu'
import { SpaceIcon } from '@/features/spaces/ui/space-icon'
import { useSignOut } from '@/hooks/use-sign-out'
import { writeBrowserCookie } from '@/lib/browser-cookie'
import {
  AppShell,
  type AppShellNavLink,
  DrawerAccountButton,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  InstallApp,
  InstallAppMenuItem,
  type NavSection,
  SidebarMenu,
  SidebarMenuItem,
  useCommandShortcut,
} from '@cbrl/design'
import { History, LogOut, Settings } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { CommandPalette } from './command-palette'
import { LEGACY_TITLES, NAV_LABEL, NAV_SECTIONS } from './nav'
import { openSettings, settingsHash, SettingsModal } from './settings-modal'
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
    writeBrowserCookie(SIDEBAR_COOKIE, next ? 'open' : 'collapsed', { path: '/' })
    // The loading shell reads the state from here (see `SidebarStateScript`).
    document.documentElement.dataset[SIDEBAR_ATTRIBUTE] = next ? 'open' : 'collapsed'
  }
  const pathname = usePathname()
  const signOut = useSignOut()
  useSettingsShortcut()
  const [searchOpen, setSearchOpen] = useCommandShortcut()
  const sections = useNavSections()

  return (
    <AppBarTitleProvider>
      <AppShell
        sections={sections}
        navLabel={NAV_LABEL}
        // Phones: the app name on top of the drawer, linking home (Claude app).
        appName={{ label: 'Fluxi', href: '/painel' }}
        pathname={pathname}
        // Transações, on a phone, writes the month it shows there.
        title={
          pathname === '/transacoes' ? (
            <AppBarTitleSlot fallback="Transações" />
          ) : (
            LEGACY_TITLES[pathname]
          )
        }
        renderNavLink={renderNavLink}
        open={open}
        onOpenChange={changeOpen}
        search={{ label: 'Procurar', shortcut: 'Ctrl+K', onSelect: () => setSearchOpen(true) }}
        // Phones: the drawer's foot is the space + account card (as the sidebar's
        // trigger); it opens Configurações, where the space switcher lives (Oilio).
        drawerFooter={<SpaceDrawerAccount account={account} space={spaces?.current ?? null} />}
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
                <InstallAppMenuItem />
                {legacyScreens && (
                  <DropdownMenuItem asChild>
                    <Link href="/linha-do-tempo">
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
        <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
        <InstallApp appName="Fluxi" storageKey="fluxi:install-app:snoozed-until" />
        <SettingsModal
          account={account}
          space={spaces?.current ?? null}
          spaces={spaces}
          onSignOut={() => void signOut()}
        />
      </AppShell>
    </AppBarTitleProvider>
  )
}

/**
 * The pages with their sidebar quick actions: the "+" at the end of the
 * Transações row opens the new-transaction sheet (desktop).
 */
function useNavSections(): NavSection[] {
  const { openNew } = useLedgerUi()
  return useMemo(() => {
    const items = [{ label: 'Nova transação', onSelect: () => openNew() }]
    // Named after its row, so it never clashes with the page's own "Nova transação".
    return NAV_SECTIONS.map((section) => ({
      ...section,
      items: section.items.map((item) =>
        item.href === '/transacoes'
          ? { ...item, rowActions: { label: `Nova transação em ${item.label}`, items } }
          : item,
      ),
    }))
  }, [openNew])
}

/** Phones: the drawer's account card — the current space over who is signed in. */
function SpaceDrawerAccount({ account, space }: { account: MenuAccount; space: Space | null }) {
  const title = space?.name ?? account.name ?? 'Conta'
  const subtitle = account.name ?? account.email
  return (
    <DrawerAccountButton
      aria-label={`Configurações — ${title}, ${subtitle}`}
      avatar={
        <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
          <SpaceIcon icon={space?.icon ?? 'user'} labelled />
        </span>
      }
      name={title}
      secondary={subtitle}
      onOpen={() => openSettings('conta')}
    />
  )
}

/** Ctrl/⌘+, opens the settings (as in the Claude app). */
function useSettingsShortcut() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === ',' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        openSettings('conta')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
