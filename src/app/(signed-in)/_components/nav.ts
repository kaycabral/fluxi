import type { NavItem, NavSection } from '@cbrl/design'
import { CalendarSync, Landmark, LayoutDashboard, ListIcon, PiggyBank, Target } from 'lucide-react'

/** The pages of the new layout, in the sidebar (and in its loading skeleton). */
export const NAV: NavItem[] = [
  { href: '/painel', label: 'Painel', icon: LayoutDashboard, match: 'exact' },
  { href: '/transacoes', label: 'Transações', icon: ListIcon, match: 'prefix' },
  { href: '/assinaturas', label: 'Assinaturas', icon: CalendarSync, match: 'prefix' },
  { href: '/orcamento', label: 'Orçamento', icon: PiggyBank, match: 'prefix' },
  { href: '/objetivos', label: 'Objetivos', icon: Target, match: 'prefix' },
  { href: '/patrimonio', label: 'Patrimônio', icon: Landmark, match: 'prefix' },
]

/** The pages, as the design-system shell takes them (one unlabelled group). */
export const NAV_SECTIONS: NavSection[] = [{ label: '', items: NAV }]

/** Accessible name of the pages' landmark. */
export const NAV_LABEL = 'Seções'

/** Phone header titles of the legacy screens (out of the nav, so the shell can't derive them). */
export const LEGACY_TITLES: Readonly<Record<string, string>> = {
  '/a-pagar': 'A pagar',
  '/contas': 'Bancos e contas',
  '/linha-do-tempo': 'Linha do tempo',
}
