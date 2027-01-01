'use client'

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const AppBarTitleContext = createContext<{
  target: HTMLElement | null
  setTarget: (target: HTMLElement | null) => void
}>({ target: null, setTarget: () => undefined })

/** Lets a screen write its own title in the phone app bar (around the `AppShell`). */
export function AppBarTitleProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const value = useMemo(() => ({ target, setTarget }), [target])
  return <AppBarTitleContext value={value}>{children}</AppBarTitleContext>
}

/** The `title` of the `AppShell` where a screen writes its own; `fallback` until it does. */
export function AppBarTitleSlot({ fallback }: { fallback: string }) {
  const { setTarget } = useContext(AppBarTitleContext)
  return (
    <>
      <span ref={setTarget} className="peer" />
      <span className="hidden peer-empty:inline">{fallback}</span>
    </>
  )
}

/** Writes `children` in the phone app bar; nothing where there is none. */
export function AppBarTitle({ children }: { children: ReactNode }) {
  const { target } = useContext(AppBarTitleContext)
  return target === null ? null : createPortal(children, target)
}
