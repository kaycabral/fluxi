import { formatMoney, formatSignedMoney } from '@/features/ledger/core/format'
import { formatAmountFromCents } from '@cbrl/br/money'
import { cn } from '@cbrl/design'
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'

/**
 * Red below zero: for a balance and for the figure of a widget (a card), which is
 * meant to catch the eye. In a list what goes in or out tells by its sign alone.
 */
export function toneOf(cents: number | null): string {
  return cents !== null && cents < 0 ? 'text-destructive' : ''
}

/** A money amount with cents, tabular, optionally signed and toned. */
export function Money({
  cents,
  signed = false,
  tone = false,
  className,
}: {
  cents: number
  signed?: boolean
  /** A balance or a widget's figure: red below zero, neutral above. */
  tone?: boolean
  className?: string
}) {
  const format = useMoneyFormat()
  return (
    <span className={cn('tabular-nums', tone && !format.hidden && toneOf(cents), className)}>
      {signed ? format.signedMoney(cents) : format.money(cents)}
    </span>
  )
}

const HIDDEN = 'R$ ••••'

const HideValuesContext = createContext(false)

/** Masks every amount under it (the dashboard's "ocultar valores"). */
export function HideValuesProvider({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return <HideValuesContext.Provider value={hidden}>{children}</HideValuesContext.Provider>
}

/** Whether amounts are masked here. */
export function useValuesHidden(): boolean {
  return useContext(HideValuesContext)
}

/** Money formatters that honor {@link HideValuesProvider}. */
export function useMoneyFormat() {
  const hidden = useValuesHidden()
  return {
    hidden,
    money: (cents: number) => (hidden ? HIDDEN : formatMoney(cents)),
    signedMoney: (cents: number) => (hidden ? HIDDEN : formatSignedMoney(cents)),
    amount: (cents: number) => (hidden ? '••••' : formatAmountFromCents(cents)),
  }
}

const STORAGE_KEY = 'fluxi:hide-values'
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** The "ocultar valores" preference, kept in this browser. */
export function useHideValuesPreference(): [boolean, (hidden: boolean) => void] {
  const hidden = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(STORAGE_KEY) === '1',
    () => false,
  )
  const set = (next: boolean) => {
    if (next) window.localStorage.setItem(STORAGE_KEY, '1')
    else window.localStorage.removeItem(STORAGE_KEY)
    for (const listener of listeners) listener()
  }
  return [hidden, set]
}
