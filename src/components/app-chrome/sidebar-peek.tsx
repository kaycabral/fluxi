'use client'

import {
  Button,
  cn,
  Sidebar,
  SidebarRail,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSidebar,
} from '@cbrl/design'
import { ChevronLeft, ChevronRight, PanelLeft } from 'lucide-react'
import * as React from 'react'

/*
 * Candidate for `@cbrl/design`: the Claude-app sidebar behavior. Collapsed,
 * the sidebar is fully off-canvas; hovering the toggle or the window's left
 * edge slides it in over the content ("peek") until the pointer leaves it,
 * and clicking the toggle pins it open (Ctrl/⌘+B too). A fixed toolbar on the
 * top left holds the toggle and the history back/forward buttons. Free of app
 * imports so it can move as is.
 */

/** Pointer grace before a peek closes (crossing gaps, small overshoots). */
const PEEK_CLOSE_DELAY = 250

type Peek = { peeking: boolean; show: () => void; hideSoon: () => void; hideNow: () => void }

const PeekContext = React.createContext<Peek | null>(null)

function usePeek(): Peek {
  const peek = React.useContext(PeekContext)
  if (peek === null) throw new Error('usePeek must be used within <SidebarPeekProvider>')
  return peek
}

/** Goes inside `SidebarProvider`, around `PeekSidebar` and `AppToolbar`. */
export function SidebarPeekProvider({ children }: { children: React.ReactNode }) {
  const { open, isMobile } = useSidebar()
  const [peeking, setPeeking] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const clear = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  const value = React.useMemo<Peek>(
    () => ({
      peeking: peeking && !open && !isMobile,
      show: () => {
        clear()
        setPeeking(true)
      },
      hideSoon: () => {
        clear()
        timer.current = setTimeout(() => setPeeking(false), PEEK_CLOSE_DELAY)
      },
      hideNow: () => {
        clear()
        setPeeking(false)
      },
    }),
    [peeking, open, isMobile],
  )
  React.useEffect(() => clear, [])
  return <PeekContext.Provider value={value}>{children}</PeekContext.Provider>
}

/**
 * The DS `Sidebar`, off-canvas when collapsed, that slides in over the
 * content while peeking. A thin strip on the left edge starts a peek.
 */
export function PeekSidebar({
  className,
  children,
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  const { open, isMobile } = useSidebar()
  const { peeking, show, hideSoon } = usePeek()
  return (
    <>
      {!open && !isMobile ? (
        <div
          aria-hidden
          data-slot="sidebar-peek-edge"
          onMouseEnter={show}
          onMouseLeave={hideSoon}
          className="fixed inset-y-0 left-0 z-20 w-2"
        />
      ) : null}
      <Sidebar
        collapsible="offcanvas"
        data-peeking={peeking || undefined}
        onMouseEnter={peeking ? show : undefined}
        onMouseLeave={peeking ? hideSoon : undefined}
        className={cn(peeking && '!left-0 z-40 shadow-xl', className)}
        {...props}
      >
        {children}
        {/* The edge: click collapses a pinned sidebar and pins a peeking one
            (peeking, the sidebar is still collapsed, so toggling pins it). */}
        <SidebarRail />
      </Sidebar>
    </>
  )
}

export type AppToolbarLabels = {
  show: string
  hide: string
  back: string
  forward: string
  /** Shortcut hint in the toggle's tooltip. */
  shortcut: string
}

const DEFAULT_TOOLBAR_LABELS: AppToolbarLabels = {
  show: 'Show sidebar',
  hide: 'Hide sidebar',
  back: 'Back',
  forward: 'Forward',
  shortcut: 'Ctrl+B',
}

/** Space the fixed toolbar takes on top of the sidebar and the content (md+). */
export const APP_TOOLBAR_HEIGHT = 'h-12'

/**
 * Fixed on the top left (md+): the sidebar toggle (hover peeks, click pins)
 * and the history back/forward buttons. Leave `APP_TOOLBAR_HEIGHT` free at the
 * top of the sidebar and of the content.
 */
export function AppToolbar({
  labels: labelsProp,
  onBack = () => window.history.back(),
  onForward = () => window.history.forward(),
}: {
  labels?: Partial<AppToolbarLabels>
  onBack?: () => void
  onForward?: () => void
}) {
  const labels = { ...DEFAULT_TOOLBAR_LABELS, ...labelsProp }
  const { open, toggleSidebar } = useSidebar()
  const { show, hideSoon, hideNow } = usePeek()
  const toggleLabel = open ? labels.hide : labels.show

  return (
    <div
      data-slot="app-toolbar"
      className={cn(
        'fixed top-0 left-0 z-50 hidden items-center gap-0.5 px-2 md:flex',
        APP_TOOLBAR_HEIGHT,
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={toggleLabel}
            aria-expanded={open}
            onMouseEnter={open ? undefined : show}
            onMouseLeave={open ? undefined : hideSoon}
            onClick={() => {
              hideNow()
              toggleSidebar()
            }}
          >
            <PanelLeft aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {toggleLabel} <kbd className="ml-1 opacity-70">{labels.shortcut}</kbd>
        </TooltipContent>
      </Tooltip>
      <Button variant="ghost" size="icon-sm" aria-label={labels.back} onClick={onBack}>
        <ChevronLeft aria-hidden />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={labels.forward} onClick={onForward}>
        <ChevronRight aria-hidden />
      </Button>
    </div>
  )
}
