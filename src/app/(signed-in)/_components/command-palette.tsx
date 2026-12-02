'use client'

import { useLedgerUi } from '@/features/ledger/ui/ledger-shell'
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
  Settings,
  Target,
} from 'lucide-react'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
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
 * ⌘K / Ctrl+K: the app's search palette (Claude's "Procurar"): jump to a page
 * or run a key action. The open state lives with the shell, whose sidebar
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
  const run = (action: () => void) => {
    setOpen(false)
    action()
  }
  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Procurar"
      description="Vá para uma página ou faça uma ação"
    >
      <CommandInput placeholder="Procurar páginas e ações…" />
      <CommandList>
        <CommandEmpty>Nada encontrado.</CommandEmpty>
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
      </CommandList>
    </CommandDialog>
  )
}
