'use client'

import {
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  ScrollArea,
  useScrollStrip,
} from '@cbrl/design'
import { Search, X } from 'lucide-react'
import * as React from 'react'

/*
 * Candidate for `@cbrl/design`: the settings modal in the Claude app's layout —
 * a "Settings" title bar, a filled search box with a clear button over the
 * section nav (grouped by dividers) and the active section's content, built
 * from `SettingsGroup` and `SettingsItem` (label left, control right). Free of
 * app imports so it can move as is; once it ships in the DS, Fluxi imports it
 * from there and this file goes away.
 */

export type SettingsDialogSection<K extends string = string> = {
  key: K
  label: string
  /** Decorative icon shown before the label (e.g. a lucide icon). */
  icon?: React.ComponentType<{ className?: string }>
  /** Shown on top of the content while this section is active. */
  description?: React.ReactNode
  /** Extra terms the search matches (what the section holds, synonyms). */
  keywords?: readonly string[]
  /** Sections sharing a group sit together; a divider separates groups. */
  group?: string
}

export type SettingsDialogLabels = {
  /** Title of the modal. */
  title: string
  /** Accessible name of the section nav. */
  nav: string
  /** Accessible name of the search box. */
  search: string
  /** Short placeholder of the search box (the nav column is narrow). */
  searchPlaceholder: string
  /** Accessible name of the search's clear button. */
  clearSearch: string
  /** Shown in the nav when no section matches. */
  noResults: string
}

const DEFAULT_LABELS: SettingsDialogLabels = {
  title: 'Settings',
  nav: 'Settings sections',
  search: 'Search settings',
  searchPlaceholder: 'Search',
  clearSearch: 'Clear search',
  noResults: 'No settings found',
}

export type SettingsDialogProps<K extends string = string> = {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  sections: readonly SettingsDialogSection<K>[]
  /** Active section (controlled). Pair with `onValueChange`. */
  value?: K
  /** Initial section when uncontrolled. Defaults to the first section. */
  defaultValue?: K
  onValueChange?: (key: K) => void
  labels?: Partial<SettingsDialogLabels>
  /** Content of the active section; apps switch on the value. */
  children?: React.ReactNode
  className?: string
}

/** Fades only the edges of the phone strip that hide sections (as in the DS). */
function fadeMask({ start, end }: { start: boolean; end: boolean }): string | undefined {
  if (!start && !end) return undefined
  const from = start ? 'transparent 0, black 1.5rem' : 'black 0'
  const to = end ? 'black calc(100% - 1.5rem), transparent 100%' : 'black 100%'
  return `linear-gradient(to right, ${from}, ${to})`
}

/** Lowercase without diacritics, so "aparencia" finds "Aparência". */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

/** Light plural folding, so "conexão" finds "Conexões" and "regra" "Regras". */
function stem(word: string): string {
  return word.replace(/(oes|aes)$/, 'ao').replace(/(?<=.{3})s$/, '')
}

/** Each word normalized, plus its plural-folded form. */
const words = (text: string) =>
  normalizeSearch(text)
    .split(/[\s\-/]+/)
    .filter(Boolean)
    .flatMap((word) => [word, stem(word)])

/**
 * Sections where every word of the query starts some word of the label or
 * keywords (accents and plurals ignored).
 */
export function matchSections<K extends string>(
  sections: readonly SettingsDialogSection<K>[],
  query: string,
): readonly SettingsDialogSection<K>[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean)
  if (terms.length === 0) return sections
  return sections.filter((section) => {
    const haystack = words([section.label, ...(section.keywords ?? [])].join(' '))
    return terms.every((term) =>
      [term, stem(term)].some((form) => haystack.some((word) => word.startsWith(form))),
    )
  })
}

/**
 * Settings modal: a title bar, then the section nav (a column from `sm`, a
 * row on phones) under a search box, beside the active section's content.
 * Typing filters the nav by label and keywords; Enter opens the first match;
 * Escape (or the clear button) empties the search before closing.
 */
export function SettingsDialog<K extends string>({
  open,
  defaultOpen,
  onOpenChange,
  sections,
  value,
  defaultValue,
  onValueChange,
  labels: labelsProp,
  children,
  className,
}: SettingsDialogProps<K>) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const [inner, setInner] = React.useState<K | undefined>(defaultValue)
  const [query, setQuery] = React.useState('')
  const searchRef = React.useRef<HTMLInputElement>(null)
  const navRef = React.useRef<HTMLElement>(null)
  const edges = useScrollStrip(navRef, '[aria-current="page"]')
  const current = value ?? inner ?? sections[0]?.key
  const active = sections.find((s) => s.key === current)
  const visible = matchSections(sections, query)

  const select = (key: K) => {
    if (value === undefined) setInner(key)
    onValueChange?.(key)
  }

  return (
    <Dialog open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="settings-dialog"
        className={cn(
          'flex h-[min(85vh,44rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl',
          className,
        )}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DialogHeader className="border-b px-4 py-3 pr-12 text-left">
          <DialogTitle className="text-base">{labels.title}</DialogTitle>
          <DialogDescription className="sr-only">{active?.label}</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 flex-1 grid-rows-[auto_1fr] sm:grid-cols-[14rem_minmax(0,1fr)] sm:grid-rows-1">
          <div className="flex min-w-0 flex-col gap-2 border-b p-3 sm:border-r sm:border-b-0">
            <InputGroup className="bg-muted/70 dark:bg-muted/50 h-8 border-transparent shadow-none">
              <InputGroupAddon align="inline-start">
                <Search aria-hidden />
              </InputGroupAddon>
              <InputGroupInput
                ref={searchRef}
                type="search"
                value={query}
                placeholder={labels.searchPlaceholder}
                aria-label={labels.search}
                className="[&::-webkit-search-cancel-button]:appearance-none"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  const first = visible[0]
                  if (event.key === 'Enter' && first !== undefined) {
                    event.preventDefault()
                    select(first.key)
                  }
                  if (event.key === 'Escape' && query !== '') {
                    // Clear first; a second Escape closes the dialog.
                    event.preventDefault()
                    event.stopPropagation()
                    setQuery('')
                  }
                }}
              />
              {query === '' ? null : (
                <InputGroupAddon align="inline-end">
                  <button
                    type="button"
                    aria-label={labels.clearSearch}
                    onClick={() => {
                      setQuery('')
                      searchRef.current?.focus()
                    }}
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex size-5 cursor-pointer items-center justify-center rounded-sm outline-none focus-visible:ring-2"
                  >
                    <X aria-hidden className="size-3.5" />
                  </button>
                </InputGroupAddon>
              )}
            </InputGroup>
            <nav
              ref={navRef}
              aria-label={labels.nav}
              data-slot="settings-dialog-nav"
              data-fade-start={edges.start || undefined}
              data-fade-end={edges.end || undefined}
              style={{ maskImage: fadeMask(edges) }}
              className="flex [scrollbar-width:none] gap-0.5 overflow-x-auto sm:flex-col sm:overflow-x-visible [&::-webkit-scrollbar]:hidden"
            >
              {visible.map(({ key, label, icon: Icon, group }, index) => (
                <React.Fragment key={key}>
                  {index > 0 && group !== visible[index - 1]?.group ? (
                    <span aria-hidden className="bg-border mx-2.5 my-2 hidden h-px sm:block" />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => select(key)}
                    aria-current={key === current ? 'page' : undefined}
                    className="text-foreground/80 hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:text-foreground focus-visible:ring-ring/50 flex shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-3"
                  >
                    {Icon ? (
                      <span aria-hidden className="flex shrink-0">
                        <Icon className="size-4" />
                      </span>
                    ) : null}
                    {label}
                  </button>
                </React.Fragment>
              ))}
              {visible.length === 0 ? (
                <p role="status" className="text-muted-foreground px-2.5 py-1.5 text-sm">
                  {labels.noResults}
                </p>
              ) : null}
            </nav>
          </div>
          <ScrollArea className="min-h-0 [&_[data-slot=scroll-area-viewport]>div]:!block">
            <div
              role="region"
              aria-label={active?.label}
              data-slot="settings-dialog-content"
              className="grid gap-8 px-6 py-5"
            >
              {active?.description ? (
                <p className="text-muted-foreground -mb-4 text-sm">{active.description}</p>
              ) : null}
              {children}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** A titled block of settings rows ("Perfil", "Geral"…). */
export function SettingsGroup({
  title,
  action,
  children,
  className,
}: {
  title?: React.ReactNode
  /** Right of the title (e.g. a button acting on the whole group). */
  action?: React.ReactNode
  children?: React.ReactNode
  className?: string
}) {
  return (
    <section data-slot="settings-group" className={cn('grid gap-1', className)}>
      {title || action ? (
        <div className="flex min-h-8 items-center justify-between gap-4">
          {title ? <h3 className="text-sm font-medium">{title}</h3> : <span />}
          {action}
        </div>
      ) : null}
      <div className="grid">{children}</div>
    </section>
  )
}

/** One setting: label (and description) on the left, its control on the right. */
export function SettingsItem({
  label,
  description,
  children,
  className,
}: {
  label: React.ReactNode
  description?: React.ReactNode
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div
      data-slot="settings-item"
      className={cn(
        'flex min-h-12 items-center justify-between gap-6 border-b py-2.5 last:border-b-0',
        className,
      )}
    >
      <div className="grid min-w-0 gap-0.5">
        <div className="text-sm">{label}</div>
        {description ? (
          <p className="text-muted-foreground text-sm leading-snug">{description}</p>
        ) : null}
      </div>
      {children === undefined ? null : <div className="flex shrink-0 items-center">{children}</div>}
    </div>
  )
}
