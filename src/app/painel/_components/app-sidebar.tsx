'use client'

import {
  APP_TOOLBAR_HEIGHT,
  AppToolbar,
  PeekSidebar,
  SidebarPeekProvider,
} from '@/components/app-chrome/sidebar-peek'
import { BrandLink } from '@/components/brand-link'
import type { Space } from '@/features/spaces/core/space'
import { SpaceAccountMenu, type MenuAccount } from '@/features/spaces/ui/space-account-menu'
import { useSignOut } from '@/hooks/use-sign-out'
import { writeBrowserCookie } from '@/lib/browser-cookie'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  isNavItemActive,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  TooltipProvider,
  useSidebar,
} from '@cbrl/design'
import { History, LogOut, Settings } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { NAV } from './nav'
import { settingsHash, SettingsModal } from './settings-modal'
import { SIDEBAR_ATTRIBUTE, SIDEBAR_COOKIE } from './sidebar-state'

/**
 * Chrome of the new layout, composed from the `@cbrl/design` sidebar
 * primitives in Oilio's arrangement: the brand on top, the pages (dashboard,
 * calendar, entries, budget) below it and, at the bottom, one menu whose
 * trigger is the current space and that holds the account, the spaces and the
 * account actions ("Configurações" opens the settings modal, the MVP screens
 * outside production, "Sair"). On desktop it behaves like the Claude app: a
 * fixed toolbar on the top left (toggle, back, forward); collapsed, the
 * sidebar is fully hidden and hovering the toggle or the left edge peeks it
 * over the content, clicking pins it (Ctrl/⌘+B too). On mobile, where the
 * sidebar is a sheet, the header keeps the trigger that opens it.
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
  useSettingsShortcut()

  return (
    <TooltipProvider delayDuration={0}>
      <SidebarProvider open={open} onOpenChange={changeOpen}>
        <SidebarPeekProvider>
          <AppToolbar
            labels={{
              show: 'Mostrar barra lateral',
              hide: 'Ocultar barra lateral',
              back: 'Voltar',
              forward: 'Avançar',
            }}
          />
          <PeekSidebar>
            <SidebarBrand />
            <SidebarContent>
              <Nav pathname={pathname} />
            </SidebarContent>
            <SidebarFooter>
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
            </SidebarFooter>
          </PeekSidebar>
          <SidebarInset>
            <div aria-hidden className={`hidden shrink-0 md:block ${APP_TOOLBAR_HEIGHT}`} />
            <header className="border-border bg-card/60 z-30 flex h-14 shrink-0 items-center gap-3 border-b px-4 backdrop-blur md:hidden">
              <SidebarTrigger className="md:hidden" aria-label="Abrir menu" />
            </header>
            <div
              data-slot="app-scroll"
              className="min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto overscroll-contain has-[[data-fills-viewport]]:[scrollbar-gutter:auto]"
            >
              {children}
            </div>
            <SettingsModal account={account} />
          </SidebarInset>
        </SidebarPeekProvider>
      </SidebarProvider>
    </TooltipProvider>
  )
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

/**
 * The brand on top of the sidebar, under the fixed toolbar (also drawn by
 * the loading shell); its mark lines up with the nav icons' left edge.
 */
export function SidebarBrand() {
  return (
    <SidebarHeader className="md:pt-12">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <BrandLink href="/painel" className="text-base font-bold tracking-tight">
          <span>Fluxi</span>
        </BrandLink>
      </div>
    </SidebarHeader>
  )
}

/** The pages (also drawn by the loading shell, already navigable). */
export function Nav({ pathname }: { pathname: string }) {
  const { setOpenMobile } = useSidebar()
  return (
    <nav aria-label="Seções">
      <SidebarGroup>
        <SidebarGroupContent>
          <SidebarMenu>
            {NAV.map((item) => (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  asChild
                  isActive={isNavItemActive(item, pathname)}
                  tooltip={item.label}
                >
                  <Link href={{ pathname: item.href }} onClick={() => setOpenMobile(false)}>
                    <item.icon />
                    <span>{item.label}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </nav>
  )
}
