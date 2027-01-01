'use client'

import { accountIdsIn } from '@/features/ledger/core/account-filter'
import type { ActionResult } from '@/features/ledger/core/action-result'
import {
  editEntryValues,
  newEntryValues,
  type EditTarget,
  type EntryFormValues,
} from '@/features/ledger/core/entry-form'
import type { Month } from '@/features/ledger/core/month'
import { isoDate } from '@/features/ledger/core/month'
import type { EditScope } from '@/features/ledger/core/scoped-edit'
import { parseSearchParams } from '@/features/ledger/core/search'
import { seriesOf } from '@/features/ledger/core/series'
import type { EntryKind } from '@/features/ledger/core/types'
import type { LedgerRefs } from '@/features/ledger/core/view'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { EntryForm } from './entry-sheet'
import { ScopeDialog, type ScopeRequest } from './scope-dialog'
import { rememberShapeHint } from './skeleton-shape-hint'
import { useUndo } from './undo'

type LedgerUi = {
  refs: LedgerRefs
  /**
   * New entry. `date` pre-fills the date; else `month` (today's day in that
   * month); else today. `values` carries what the quick add already typed.
   */
  openNew: (options?: NewEntryOptions) => void
  /** Edit an entry or one occurrence of it. */
  openEdit: (target: EditTarget) => void
  /** Ask where an occurrence change applies; null when cancelled. */
  requestScope: (request: ScopeRequest) => Promise<EditScope | null>
  /** After a successful write: say `message`, with "Desfazer" when the write is undoable. */
  offerUndo: (result: ActionResult, message: string) => void
}

export type NewEntryOptions = {
  month?: Month
  date?: string
  values?: Partial<EntryFormValues>
}

const LedgerUiContext = createContext<LedgerUi | null>(null)

export function useLedgerUi(): LedgerUi {
  const value = useContext(LedgerUiContext)
  if (value === null) throw new Error('useLedgerUi must be used inside <LedgerShell>')
  return value
}

/**
 * The space's refs when inside `<LedgerShell>`, else `null`: for the loading
 * skeletons, which also render before the shell (static shell).
 */
export function useLedgerRefs(): LedgerRefs | null {
  return useContext(LedgerUiContext)?.refs ?? null
}

type AccountRefs = Pick<LedgerRefs, 'banks' | 'accounts' | 'usualAccountId'>

/**
 * The account used the most lately; without one, the first active checking
 * account in bank order (else any active account).
 */
export function defaultAccountOf(refs: AccountRefs): string {
  const active = refs.banks.flatMap((bank) =>
    refs.accounts.filter((a) => a.bankId === bank.id && !a.archived),
  )
  const usual = active.find((a) => a.id === refs.usualAccountId)
  return (usual ?? active.find((a) => a.type === 'checking') ?? active[0])?.id ?? ''
}

/**
 * What a new entry takes from the filters on the screen (the URL holds them):
 * the account when they leave only one, and the kind. Category, budget group
 * and tags are left alone: filled in unnoticed they would misclassify it.
 */
export function newEntryDefaults(refs: AccountRefs): {
  accountId: string
  kind?: EntryKind
} {
  const filters = parseSearchParams(new URLSearchParams(window.location.search))
  const [only, ...others] = accountIdsIn(filters, refs.accounts) ?? []
  return {
    accountId: only !== undefined && others.length === 0 ? only : defaultAccountOf(refs),
    kind: filters.kind === '' ? undefined : filters.kind,
  }
}

type SheetSession = { id: number; target: EditTarget | null; initial: EntryFormValues }

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
}

/**
 * Signed-in shell of the ledger: owns the full-page entry editor (Google
 * Calendar's event page), the scope dialog, the N shortcut and "Desfazer" (Z), and exposes them to the views through {@link useLedgerUi}.
 */
export function LedgerShell({ refs, children }: { refs: LedgerRefs; children: React.ReactNode }) {
  // How many rows the next cold load's skeletons draw (counts only).
  useEffect(() => {
    const active = refs.budgetGroups.filter((g) => !g.archived)
    rememberShapeHint({
      groups: active.length,
      pots: active.filter((g) => g.goal === 'minimum').length,
    })
  }, [refs.budgetGroups])
  const [session, setSession] = useState<SheetSession | null>(null)
  const [open, setOpen] = useState(false)
  const [scopeRequest, setScopeRequest] = useState<ScopeRequest | null>(null)
  const resolveScope = useRef<((scope: EditScope | null) => void) | null>(null)
  const counter = useRef(0)

  const offerUndo = useUndo(isTyping)

  const openNew = useCallback(
    (options?: NewEntryOptions) => {
      const today = refs.today
      const date =
        options?.date ??
        (options?.month === undefined ? today : isoDate(options.month, Number(today.slice(8, 10))))
      const defaults = newEntryDefaults(refs)
      counter.current += 1
      setSession({
        id: counter.current,
        target: null,
        initial: {
          ...newEntryValues({
            date,
            accountId: defaults.accountId,
            kind: options?.values?.kind ?? defaults.kind,
          }),
          ...options?.values,
        },
      })
      setOpen(true)
    },
    [refs],
  )

  const openEdit = useCallback(
    (target: EditTarget) => {
      counter.current += 1
      const initial = editEntryValues(target, {
        series: seriesOf(target.entry, refs.series),
        today: refs.today,
      })
      setSession({ id: counter.current, target, initial })
      setOpen(true)
    },
    [refs.series],
  )

  const requestScope = useCallback((request: ScopeRequest) => {
    setScopeRequest(request)
    return new Promise<EditScope | null>((resolve) => {
      resolveScope.current = resolve
    })
  }, [])

  const onResolveScope = (scope: EditScope | null) => {
    resolveScope.current?.(scope)
    resolveScope.current = null
    setScopeRequest(null)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return
      if (open || isTyping(event.target)) return
      event.preventDefault()
      openNew()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, openNew])

  const value = useMemo(
    () => ({ refs, openNew, openEdit, requestScope, offerUndo }),
    [refs, openNew, openEdit, requestScope, offerUndo],
  )

  return (
    <LedgerUiContext.Provider value={value}>
      {children}
      {session !== null && (
        <EntryForm
          key={session.id}
          refs={refs}
          target={session.target}
          initial={session.initial}
          requestScope={requestScope}
          offerUndo={offerUndo}
          open={open}
          onOpenChange={setOpen}
        >
          {/* Nested inside the dialog while it is open, so Radix stacks the layers (focus trap, outside clicks). */}
          {open && <ScopeDialog request={scopeRequest} onResolve={onResolveScope} />}
        </EntryForm>
      )}
      {!open && <ScopeDialog request={scopeRequest} onResolve={onResolveScope} />}
    </LedgerUiContext.Provider>
  )
}
