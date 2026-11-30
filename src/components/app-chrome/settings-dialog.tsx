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
import { Search } from 'lucide-react'
import * as React from 'react'

/*
 * Candidate for `@cbrl/design`: the DS `SettingsDialog` plus a search box over
 * the section nav. Kept free of app imports so it can move as is; once it
 * ships in the DS, Fluxi imports it from there and this file goes away.
 */

export type SettingsDialogSection<K extends string = string> = {
  key: K
  label: string
  /** Decorative icon shown before the label (e.g. a lucide icon). */
  icon?: React.ComponentType<{ className?: string }>
  /** Shown under the title in the header while this section is active. */
  description?: React.ReactNode
  /** Extra terms the search matches (what the section holds, synonyms). */
  keywords?: readonly string[]
}

export type SettingsDialogLabels = {
  /** Accessible name of the section nav. */
  nav: string
  /** Accessible name of the search box. */
  search: string
  /** Short placeholder of the search box (the nav column is narrow). */
  searchPlaceholder: string
  /** Shown in the nav when no section matches. */
  noResults: string
}

const DEFAULT_LABELS: SettingsDialogLabels = {
  nav: 'Settings sections',
  search: 'Search settings',
  searchPlaceholder: 'Search',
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
  /** Overrides the header title (defaults to the active section's label). */
  title?: React.ReactNode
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
 * Settings modal shell: a search box over the section nav (a column from `sm`,
 * a row on phones), a header with the active section's label/description and
 * a scrolling content area. Typing filters the nav by label and keywords;
 * Enter opens the first match. Which sections a user may see and how each
 * loads its data stay in the app.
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
  title,
  children,
  className,
}: SettingsDialogProps<K>) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const [inner, setInner] = React.useState<K | undefined>(defaultValue)
  const [query, setQuery] = React.useState('')
  const current = value ?? inner ?? sections[0]?.key
  const active = sections.find((s) => s.key === current)
  const visible = matchSections(sections, query)
  const navRef = React.useRef<HTMLElement>(null)
  const edges = useScrollStrip(navRef, '[aria-current="page"]')

  const select = (key: K) => {
    if (value === undefined) setInner(key)
    onValueChange?.(key)
  }

  return (
    <Dialog open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="settings-dialog"
        className={cn(
          'grid h-[min(85vh,40rem)] max-w-3xl grid-rows-[auto_1fr] gap-0 overflow-hidden p-0 sm:max-w-3xl sm:grid-cols-[13rem_minmax(0,1fr)] sm:grid-rows-1',
          className,
        )}
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <div className="bg-muted/40 flex min-w-0 flex-col gap-2 border-b p-2 sm:border-r sm:border-b-0">
          {/* Phones: room on the right for the dialog's close button. */}
          <InputGroup className="bg-background h-8 w-auto max-sm:mr-10">
            <InputGroupAddon align="inline-start">
              <Search aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              className="[&::-webkit-search-cancel-button]:appearance-none"
              value={query}
              placeholder={labels.searchPlaceholder}
              aria-label={labels.search}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                const first = visible[0]
                if (event.key === 'Enter' && first !== undefined) {
                  event.preventDefault()
                  select(first.key)
                }
              }}
            />
          </InputGroup>
          <nav
            ref={navRef}
            aria-label={labels.nav}
            data-fade-start={edges.start || undefined}
            data-fade-end={edges.end || undefined}
            style={{ maskImage: fadeMask(edges) }}
            data-slot="settings-dialog-nav"
            className="flex [scrollbar-width:none] gap-0.5 overflow-x-auto sm:flex-col sm:overflow-x-visible [&::-webkit-scrollbar]:hidden"
          >
            {visible.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => select(key)}
                aria-current={key === current ? 'page' : undefined}
                className="text-muted-foreground hover:bg-background/60 aria-[current=page]:bg-background aria-[current=page]:text-foreground focus-visible:ring-ring/50 flex shrink-0 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-normal whitespace-nowrap transition-colors outline-none focus-visible:ring-3 aria-[current=page]:font-medium"
              >
                {Icon ? (
                  <span aria-hidden className="flex shrink-0">
                    <Icon className="size-4" />
                  </span>
                ) : null}
                {label}
              </button>
            ))}
            {visible.length === 0 ? (
              <p role="status" className="text-muted-foreground px-3 py-2 text-sm">
                {labels.noResults}
              </p>
            ) : null}
          </nav>
        </div>
        <div className="flex min-h-0 min-w-0 flex-col">
          <DialogHeader className="gap-1 border-b p-6 pr-14">
            <DialogTitle>{title ?? active?.label}</DialogTitle>
            {active?.description ? (
              <DialogDescription>{active.description}</DialogDescription>
            ) : (
              <DialogDescription className="sr-only">{active?.label}</DialogDescription>
            )}
          </DialogHeader>
          <ScrollArea className="min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:!block">
            <div data-slot="settings-dialog-content" className="p-6">
              {children}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  )
}
