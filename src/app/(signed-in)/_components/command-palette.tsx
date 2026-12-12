'use client'

import { searchLedgerAction } from '@/features/ledger/adapters/actions/search'
import { EMPTY_SEARCH_QUERY } from '@/features/ledger/core/search'
import type { LedgerData } from '@/features/ledger/core/view'
import { useLedgerUi } from '@/features/ledger/ui/ledger-shell'
import { PaletteResults } from '@/features/ledger/ui/palette-results'
import { transactionsHref } from '@/features/ledger/ui/transactions-link'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@cbrl/design'
import {
  CalendarDays,
  LayoutDashboard,
  ListIcon,
  PiggyBank,
  Plus,
  Search,
  Settings,
  Target,
} from 'lucide-react'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { openSettings } from './settings-modal'

/** The sidebar's pages (`nav.ts`), as typed routes. */
const PAGES: { href: Route; label: string; icon: typeof Plus }[] = [
  { href: '/painel', label: 'Painel', icon: LayoutDashboard },
  { href: '/calendario', label: 'Calendário', icon: CalendarDays },
  { href: '/transacoes', label: 'Transações', icon: ListIcon },
  { href: '/orcamento', label: 'Orçamento', icon: PiggyBank },
  { href: '/objetivos', label: 'Objetivos', icon: Target },
]

/**
 * ⌘K / Ctrl+K: the app's search palette (Claude's "Procurar"): jump to a page,
 * run a key action or search the transactions (opens "Transações" filtered by
 * the typed text, whose search ignores accents and case). The open state lives with the shell, whose sidebar
 * "Procurar" row opens it too (`useCommandShortcut` there).
 */
export function CommandPalette({
  open,
  onOpenChange: setOpen,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const { openNew } = useLedgerUi()
  const [text, setText] = useState('')
  const term = text.trim()
  // The ledger comes once per opening (fresh after edits elsewhere); the
  // search then runs on the client, as on "Transações".
  const [ledger, setLedger] = useState<{ data: LedgerData; today: string } | null>(null)
  useEffect(() => {
    if (!open) return
    let live = true
    void searchLedgerAction().then((read) => {
      if (live && read.ok) setLedger(read.data)
    })
    return () => {
      live = false
    }
  }, [open])
  const close = (next: boolean) => {
    if (!next) {
      setText('')
      setLedger(null)
    }
    setOpen(next)
  }
  const run = (action: () => void) => {
    close(false)
    action()
  }
  return (
    <CommandDialog
      open={open}
      onOpenChange={close}
      title="Procurar"
      description="Vá para uma página ou faça uma ação"
    >
      <CommandInput
        placeholder="Procurar transações, páginas e ações…"
        value={text}
        onValueChange={setText}
      />
      <CommandList>
        <CommandEmpty>Digite para procurar.</CommandEmpty>
        <CommandGroup heading="Ações">
          <CommandItem onSelect={() => run(() => openNew())}>
            <Plus aria-hidden />
            Nova transação
            <CommandShortcut>N</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => run(() => openSettings('conta'))}>
            <Settings aria-hidden />
            Configurações
            <CommandShortcut>Ctrl+,</CommandShortcut>
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="Páginas">
          {PAGES.map(({ href, label, icon: Icon }) => (
            <CommandItem key={href} onSelect={() => run(() => router.push(href))}>
              <Icon aria-hidden />
              {label}
            </CommandItem>
          ))}
        </CommandGroup>
        {term !== '' && ledger !== null && (
          <PaletteResults ledger={ledger} term={term} onPick={() => close(false)} />
        )}
        {term !== '' && (
          <CommandGroup heading={ledger === null ? 'Transações' : undefined} forceMount>
            <CommandItem
              forceMount
              value={`transacoes ${term}`}
              onSelect={() =>
                run(() => router.push(transactionsHref({ ...EMPTY_SEARCH_QUERY, text: term })))
              }
            >
              <Search aria-hidden />
              Ver todas com “{term}” em Transações
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  )
}
