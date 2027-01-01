'use client'

import { EMPTY_SEARCH_QUERY } from '@/features/ledger/core/search'
import { useLedgerUi } from '@/features/ledger/ui/ledger-shell'
import { PaletteResults } from '@/features/ledger/ui/palette-results'
import { transactionsHref } from '@/features/ledger/ui/transactions-link'
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@cbrl/design'
import {
  CalendarSync,
  Landmark,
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
import { useState } from 'react'
import { openSettings } from './settings-modal'

/** The sidebar's pages (`nav.ts`), as typed routes. */
const PAGES: { href: Route; label: string; icon: typeof Plus }[] = [
  { href: '/painel', label: 'Painel', icon: LayoutDashboard },
  { href: '/transacoes', label: 'Transações', icon: ListIcon },
  { href: '/assinaturas', label: 'Assinaturas', icon: CalendarSync },
  { href: '/orcamento', label: 'Orçamento', icon: PiggyBank },
  { href: '/objetivos', label: 'Objetivos', icon: Target },
  { href: '/patrimonio', label: 'Patrimônio', icon: Landmark },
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
  const close = (next: boolean) => {
    if (!next) setText('')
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
        {term !== '' && <PaletteResults term={term} onPick={() => close(false)} />}
        {term !== '' && (
          <CommandGroup forceMount>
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
